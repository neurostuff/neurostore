import os
import traceback
from pathlib import Path

from sqlalchemy import select

from neurosynth_compose.core import celery_app
from neurosynth_compose.database import db
from neurosynth_compose.map_types import canonicalize_map_type
from neurosynth_compose.models import (
    NeurostoreAnalysis,
    NeurovaultCollection,
    NeurovaultFile,
)


@celery_app.task(name="neurovault.upload")
def file_upload_neurovault(fpath, id, neurovault_access_token):
    from pynv import Client

    try:
        record = db.session.execute(
            select(NeurovaultFile).where(NeurovaultFile.id == id)
        ).scalar_one()
    except:  # noqa: E722
        db.session.rollback()
        record = db.session.execute(
            select(NeurovaultFile).where(NeurovaultFile.id == id)
        ).scalar_one()

    # record = NeurovaultFile.query.filter_by(id=id).one()
    api = Client(access_token=neurovault_access_token)
    fname = Path(fpath).name

    map_type = "Other"

    if fname.startswith("z"):
        map_type = "Z"
    elif fname.startswith("p"):
        map_type = "P"
    elif fname.startswith("stat"):
        map_type = "U"
    map_type = canonicalize_map_type(map_type)

    try:
        collection = record.neurovault_collection
        nv_file = api.add_image(
            # An unlisted collection takes uploads only at its private token.
            collection.neurovault_id if collection is not None else record.collection_id,
            fpath,
            # https://github.com/NeuroVault/NeuroVault/blob/e3dc3c7767af12a3a7574eda64dcc9b749da8728/neurovault/apps/statmaps/models.py#LL1409C5-L1421C6
            modality="Other",  # no good way to determine if all inputs were the same modality
            # models.CharField(choices=
            # [
            # ('T', 'T map'),
            # ('Z', 'Z map'),
            # ('F', 'F map'),
            # ('X2', 'Chi squared map'),
            # ('P', 'P map (given null hypothesis)'),
            # ('IP', '1-P map ("inverted" probability)'),
            # ('M', 'multivariate-beta map'),
            # ('U', 'univariate-beta map'),
            # ('R', 'ROI/mask'),
            # ('Pa', 'parcellation'),
            # ('A', 'anatomical'),
            # ('V', 'variance'),
            # ('Other', 'other')]
            map_type=map_type,
            # https://github.com/NeuroVault/NeuroVault/blob/e3dc3c7767af12a3a7574eda64dcc9b749da8728/neurovault/apps/statmaps/models.py#LL1278C5-L1283C6
            analysis_level="M",
            is_valid=True,
            name=fname,
        )
        record.value_type = map_type
        record.image_id = nv_file["id"]
        record.url = nv_file["url"]
        record.filename = nv_file["file"]
        record.space = nv_file["target_template_image"]
        record.status = "OK"

        # remove file
        os.remove(fpath)

    except Exception as exception:  # noqa: E722
        record.exception = str(exception)
        record.traceback = traceback.format_exc()
        record.status = "FAILED"

    try:
        db.session.add(record)
    except:  # noqa: E722
        db.session.rollback()
        raise
    else:
        db.session.commit()


@celery_app.task(name="neurostore.analysis_upload")
def create_or_update_neurostore_analysis(
    ns_analysis_id,
    cluster_table,
    nv_collection_id,
    access_token,
    service_settings,
):
    import pandas as pd
    from neurosynth_compose.resources.neurostore import neurostore_session
    from neurosynth_compose.resources.resource_services import compose_client_token

    try:
        settings = service_settings
        ns_analysis = db.session.execute(
            select(NeurostoreAnalysis).where(NeurostoreAnalysis.id == ns_analysis_id)
        ).scalar_one()
        nv_collection = db.session.execute(
            select(NeurovaultCollection).where(
                NeurovaultCollection.id == nv_collection_id
            )
        ).scalar_one()

        # use the client to authenticate if user credentials were not used
        if not access_token:
            access_token = compose_client_token(settings)

        ns_ses = neurostore_session(access_token, settings["NEUROSTORE_API_URL"])

        # get the study(project) the (meta)analysis is associated with
        analysis_data = {
            "name": ns_analysis.meta_analysis.name or "Untitled",
            "study": ns_analysis.neurostore_study_id,
            "metadata": {},
        }

        # parse the cluster table to get coordinates
        points = []
        if cluster_table:
            cluster_df = pd.read_csv(cluster_table, sep="\t")
            point_idx = 0
            for _, row in cluster_df.iterrows():
                point = {
                    "coordinates": [row.X, row.Y, row.Z],
                    "kind": "center of mass",  # make this dynamic
                    "space": "MNI",  # make this dynamic
                    "values": [
                        {
                            "kind": "Z",
                            "value": row["Peak Stat"],
                        }
                    ],
                    "order": point_idx,
                }
                if not pd.isna(row["Cluster Size (mm3)"]):
                    point["subpeak"] = False
                    point["cluster_size"] = row["Cluster Size (mm3)"]
                else:
                    point["subpeak"] = True
                points.append(point)
                point_idx += 1
        # reference the uploaded images on neurovault to associate images
        images = []
        for image_idx, nv_file in enumerate(nv_collection.files):
            image = {
                "url": nv_file.url,
                "filename": nv_file.filename,
                "space": nv_file.space,
                "value_type": canonicalize_map_type(nv_file.value_type),
                "order": image_idx,
            }
            images.append(image)

        if cluster_table:
            analysis_data["metadata"].update(
                {"cluster_table": cluster_table.split("/")[-1]}
            )
        if points:
            analysis_data["points"] = points
        if images:
            analysis_data["images"] = images

        # if the analysis already exists, update it
        if ns_analysis.neurostore_id:
            ns_analysis_get = ns_ses.get(f"/api/analyses/{ns_analysis.neurostore_id}")
            if ns_analysis_get.status_code == 200:
                analysis_data["metadata"].update(
                    ns_analysis_get.json().get("metadata", {})
                )
                ns_analysis_res = ns_ses.put(
                    f"/api/analyses/{ns_analysis.neurostore_id}", json=analysis_data
                )
        else:
            # create a new analysis
            ns_analysis_res = ns_ses.post("/api/analyses/", json=analysis_data)

        if ns_analysis_res.status_code != 200:
            ns_analysis.status = "FAILED"
            ns_analysis.traceback = ns_analysis_res.text
        else:
            ns_analysis.neurostore_id = ns_analysis_res.json()["id"]
            ns_analysis.status = "OK"
    except Exception as exception:  # noqa: E722
        ns_analysis.exception = str(exception)
        ns_analysis.traceback = traceback.format_exc()
        ns_analysis.status = "FAILED"

    db.session.add(ns_analysis)
    db.session.commit()


@celery_app.task(name="neurovault.publish_collection")
def publish_neurovault_collection(collection_id):
    """Make an unlisted NeuroVault collection public, its meta-analysis having been published.

    NeuroVault changes a private collection only through /api/my_collections/<id>/, which
    serves the collections the token's user may change: /api/collections/<token or id>/
    answers 404, because that view looks among public collections only. Afterwards both the
    id links and the token links open the collection and its images. Nothing is done if the
    meta-analysis was unlisted again before the task ran.
    """
    from pynv import Client

    from neurosynth_compose.resources.resource_services import result_is_private
    from neurosynth_compose.settings import load_settings

    record = db.session.get(NeurovaultCollection, collection_id)
    if record is None or not record.private or not record.collection_id:
        return {"collection": collection_id, "published": False, "reason": "not unlisted"}
    meta_analysis = record.result.meta_analysis if record.result else None
    if meta_analysis is None or result_is_private(meta_analysis):
        return {"collection": collection_id, "published": False, "reason": "unlisted again"}

    # pynv has no method for my_collections; its request() is public.
    Client(access_token=load_settings()["NEUROVAULT_ACCESS_TOKEN"]).request(
        "patch", f"my_collections/{record.collection_id}", json={"private": False}
    )
    record.private = False
    db.session.commit()
    return {"collection": collection_id, "published": True}
