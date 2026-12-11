from connexion import request
from marshmallow import (
    Schema,
    fields,
    post_dump,
    post_load,
    pre_load,
    validate,
    utils,
)

from neurosynth_compose.map_types import canonicalize_map_type, map_type_label
from neurosynth_compose.owners import OwnerId

# neurovault api base URL
NV_BASE = "https://neurovault.org/api"


def get_ns_base(settings=None):
    """Return the configured Neurostore API base URL.

    Schema serialization may run outside an HTTP operation, so schemas pass
    settings explicitly through their Marshmallow context. Resource helpers can
    use the request-local settings during an operation.
    """
    if settings is None:
        settings = request.state.settings
    return settings["NEUROSTORE_API_URL"].rstrip("/")


class ContextSchema(Schema):
    def __init__(self, *args, **kwargs):
        context = kwargs.pop("context", {})
        super().__init__(*args, **kwargs)
        self.context = context or {}


class BytesField(fields.Field):
    def _deserialize(self, value, attr, data, **kwargs):
        if isinstance(value, str):
            return bytes(value, encoding="latin1")
        return value

    def _serialize(self, value, obj, **kwargs):
        if isinstance(value, bytes):
            return value.decode(encoding="latin1")
        return value


class PGSQLString(fields.String):
    # https://www.commandprompt.com/blog/null-characters-workarounds-arent-good-enough/
    # null character workarounds are good enough for me
    def _deserialize(self, value, attr, data, **kwargs):
        result = super()._deserialize(value, attr, data, **kwargs)
        if result is not None:
            return result.replace("\x00", "\ufffd")


class ResultInitSchema(ContextSchema):
    meta_analysis_id = fields.String(load_only=True)
    meta_analysis = fields.Pluck(
        "MetaAnalysisSchema", "id", attribute="meta_analysis", dump_only=True
    )
    snapshot_studyset = fields.Dict()
    snapshot_annotation = fields.Dict()
    specification_snapshot = fields.Dict()


class ResultUploadSchema(ContextSchema):
    statistical_maps = fields.List(
        fields.Raw(metadata={"type": "string", "format": "binary"})
    )
    cluster_tables = fields.List(
        fields.Raw(metadata={"type": "string", "format": "binary"})
    )
    diagnostic_tables = fields.List(
        fields.Raw(metadata={"type": "string", "format": "binary"})
    )
    method_description = fields.String()
    method_references = fields.String()


class StringOrNested(fields.Nested):
    #: Default error messages.
    default_error_messages = {
        "invalid": "Not a valid string.",
        "invalid_utf8": "Not a valid utf-8 string.",
    }

    def __init__(self, nested, *args, **kwargs):
        super().__init__(nested, **kwargs)
        self._explicit_context = {}

    @property
    def context(self):
        if self._explicit_context:
            return self._explicit_context
        parent = getattr(self, "parent", None)
        if parent is not None and hasattr(parent, "context"):
            return parent.context
        return {}

    @context.setter
    def context(self, value):
        self._explicit_context = value or {}

    def _serialize(self, value, attr, obj, **kwargs):
        if value is None:
            return None
        nested = (
            False
            if self.metadata.get("nested", None) is False
            else self.context.get("nested")
        )
        info = self.context.get("info")
        if info:
            schema = self.schema
            info_fields = [
                field
                for field, f_obj in schema._declared_fields.items()
                if f_obj.metadata.get("info_field")
            ]
            schema.only = schema.set_class(info_fields)
            # set exclude to an empty set
            schema.exclude = schema.set_class()
            schema._init_fields()

        nested_attr = self.metadata.get("pluck")
        if nested or info:
            many = self.schema.many or self.many
            nested_obj = getattr(
                obj,
                (
                    self.attribute
                    if self.attribute is not None
                    else self.data_key or self.name
                ),
            )
            return self.schema.dump(nested_obj, many=many)
        elif nested_attr and self.many:
            return [getattr(v, nested_attr) for v in value]
        elif nested_attr:
            return getattr(value, nested_attr)
        else:
            if self.many:
                return [utils.ensure_text_type(v) for v in value]
            return utils.ensure_text_type(value)

    def _deserialize(self, value, attr, data, **kwargs):
        nested = self.context.get("nested")
        many = self.many

        if nested:
            if many:
                for v in value:
                    self._test_collection(v)
                return [self._load(v, data) for v in value]
        elif many:
            try:
                return [
                    utils.ensure_text_type(v).replace("\x00", "\ufffd") for v in value
                ]
            except UnicodeDecodeError as error:
                raise self.make_error("invalid_utf8") from error
        else:
            if not isinstance(value, (str, bytes, list)):
                raise self.make_error("invalid")
            if isinstance(value, list):
                try:
                    return [
                        utils.ensure_text_type(v).replace("\x00", "\ufffd")
                        for v in value
                    ]
                except UnicodeDecodeError as error:
                    raise self.make_error("invalid_utf8") from error
            try:
                return utils.ensure_text_type(value).replace("\x00", "\ufffd")
            except UnicodeDecodeError as error:
                raise self.make_error("invalid_utf8") from error


class BaseSchema(ContextSchema):
    id = PGSQLString(metadata={"info_field": True})
    created_at = fields.DateTime()
    updated_at = fields.DateTime(allow_none=True)
    user_id = OwnerId(data_key="user")
    username = fields.String(
        attribute="user.name", dump_only=True, metadata={"info_field": True}
    )


class ConditionSchema(ContextSchema):
    id = PGSQLString()
    created_at = fields.DateTime()
    updated_at = fields.DateTime(allow_none=True)
    name = PGSQLString()
    description = PGSQLString()


class TagSchema(ContextSchema):
    id = PGSQLString()
    created_at = fields.DateTime()
    updated_at = fields.DateTime(allow_none=True)
    name = PGSQLString(required=True, metadata={"info_field": True})
    group = PGSQLString(allow_none=True)
    description = PGSQLString(allow_none=True)
    official = fields.Boolean()


class SpecificationConditionSchema(BaseSchema):
    condition = fields.Pluck(ConditionSchema, "name")
    weight = fields.Float()


class EstimatorSchema(ContextSchema):
    type = fields.String()
    args = fields.Dict()


class NeurostoreStudysetSchema(ContextSchema):
    id = PGSQLString()
    created_at = fields.DateTime()
    updated_at = fields.DateTime(allow_none=True)
    studysets = fields.Nested(
        "SnapshotStudysetSummarySchema",
        attribute="snapshot_studysets",
        many=True,
        dump_only=True,
    )


class NeurostoreAnnotationSchema(ContextSchema):
    id = PGSQLString()
    annotations = fields.Nested(
        "SnapshotAnnotationSummarySchema",
        attribute="snapshot_annotations",
        many=True,
        dump_only=True,
    )


class SpecificationSchema(BaseSchema):
    type = PGSQLString()
    mask = PGSQLString(allow_none=True)
    transformer = PGSQLString(allow_none=True)
    estimator = fields.Nested("EstimatorSchema")
    name = PGSQLString(allow_none=True)
    description = PGSQLString(allow_none=True)
    database_studyset = PGSQLString(allow_none=True)
    contrast = PGSQLString(allow_none=True)
    filter = PGSQLString(allow_none=True)
    corrector = fields.Dict(allow_none=True)
    _conditions = fields.Pluck(
        SpecificationConditionSchema,
        "condition",
        many=True,
        allow_none=True,
        load_only=True,
        attribute="conditions",
        data_key="conditions",
    )
    conditions = fields.Pluck(
        ConditionSchema, "name", many=True, allow_none=True, dump_only=True
    )
    weights = fields.List(
        fields.Float(),
        allow_none=True,
        dump_only=True,
    )
    _weights = fields.Pluck(
        SpecificationConditionSchema,
        "weight",
        many=True,
        allow_none=True,
        load_only=True,
        data_key="weights",
        attribute="weights",
    )

    @post_dump
    def to_bool(self, data, **kwargs):
        conditions = data.get("conditions", None)
        if conditions:
            output_conditions = conditions[:]
            for i, cond in enumerate(conditions):
                if cond.lower() == "true":
                    output_conditions[i] = True
                elif cond.lower() == "false":
                    output_conditions[i] = False
            data["conditions"] = output_conditions

        return data

    @pre_load
    def to_string(self, data, **kwargs):
        conditions = data.get("conditions", None)
        if conditions:
            output_conditions = conditions[:]
            for i, cond in enumerate(conditions):
                if cond is True:
                    output_conditions[i] = "true"
                elif cond is False:
                    output_conditions[i] = "false"
            data["conditions"] = output_conditions

        return data


class SnapshotStudysetSchema(BaseSchema):
    snapshot = fields.Dict()
    neurostore_id = fields.Pluck(
        NeurostoreStudysetSchema, "id", attribute="neurostore_studyset"
    )
    annotations = fields.Nested(
        "SnapshotAnnotationSummarySchema",
        many=True,
        dump_only=True,
    )
    version = fields.String(allow_none=True)
    url = fields.String(dump_only=True)

    @post_dump
    def create_neurostore_url(self, data, **kwargs):
        if data.get("neurostore_id", None):
            data["url"] = "/".join(
                [
                    get_ns_base(self.context["settings"]),
                    "studysets",
                    data["neurostore_id"],
                ]
            )
        else:
            data["url"] = None
        return data


class SnapshotStudysetSummarySchema(ContextSchema):
    id = PGSQLString()
    md5 = fields.String(allow_none=True)


class SnapshotAnnotationSummarySchema(ContextSchema):
    id = PGSQLString()
    md5 = fields.String(allow_none=True)


class SnapshotAnnotationSchema(BaseSchema):
    snapshot = fields.Dict()
    neurostore_id = fields.Pluck(
        NeurostoreAnnotationSchema, "id", attribute="neurostore_annotation"
    )
    studyset = fields.Pluck(SnapshotStudysetSchema, "neurostore_id", dump_only=True)
    snapshot_studyset = fields.Nested(
        "SnapshotStudysetSummarySchema",
        dump_only=True,
    )
    snapshot_studyset_id = fields.Pluck(
        SnapshotStudysetSchema,
        "id",
        load_only=True,
        attribute="snapshot_studyset",
        data_key="snapshot_studyset_id",
    )
    url = fields.String(dump_only=True)

    @post_dump
    def create_neurostore_url(self, data, **kwargs):
        if data.get("neurostore_id", None):
            data["url"] = "/".join(
                [
                    get_ns_base(self.context["settings"]),
                    "annotations",
                    data["neurostore_id"],
                ]
            )
        else:
            data["url"] = None
        return data


class MetaAnalysisResultSchema(BaseSchema):
    meta_analysis_id = fields.String()
    cli_version = fields.String()
    cli_args = fields.Dict()
    estimator = fields.Nested(EstimatorSchema)
    neurovault_collection = fields.Nested("NeurovaultCollectionSchema", exclude=("id",))
    studyset_snapshot = fields.Pluck(
        "SnapshotStudysetSchema",
        "snapshot",
        load_only=True,
        data_key="snapshot_studyset",
    )
    annotation_snapshot = fields.Pluck(
        "SnapshotAnnotationSchema",
        "snapshot",
        load_only=True,
        data_key="snapshot_annotation",
    )
    # load_only: accept an existing snapshot ID as input (data_key = JSON key)
    studyset_snapshot_id_input = fields.String(
        load_only=True, data_key="snapshot_studyset_id", allow_none=True
    )
    annotation_snapshot_id_input = fields.String(
        load_only=True, data_key="snapshot_annotation_id", allow_none=True
    )
    # dump_only: return the linked snapshot IDs in responses
    snapshot_studyset_id = fields.String(
        dump_only=True,
        attribute="studyset_snapshot_id",
    )
    snapshot_annotation_id = fields.String(
        dump_only=True,
        attribute="annotation_snapshot_id",
    )
    diagnostic_table = fields.String(dump_only=True)
    method_description = fields.String(dump_only=True)
    method_references = fields.String(dump_only=True)
    status = fields.String()

    @post_load
    def process_data(self, data, **kwargs):
        # propagate meta-analysis id to the neurovault collection
        if data.get("neurovault_collection", None):
            data["neurovault_collection"]["meta_analysis_id"] = data["meta_analysis_id"]

        return data


class MetaAnalysisSchema(BaseSchema):
    name = fields.String(allow_none=True, metadata={"info_field": True})
    description = fields.String(allow_none=True, metadata={"info_field": True})
    public = fields.Boolean()
    provenance = fields.Dict(allow_none=True)
    tags = StringOrNested(
        TagSchema,
        metadata={"pluck": "name"},
        many=True,
        allow_none=True,
    )
    specification_id = StringOrNested(SpecificationSchema, data_key="specification")
    neurostore_analysis = fields.Nested("NeurostoreAnalysisSchema", dump_only=True)
    studyset = fields.String(
        attribute="neurostore_studyset_id", dump_only=True, allow_none=True
    )
    annotation = fields.String(
        attribute="neurostore_annotation_id", dump_only=True, allow_none=True
    )
    project_id = StringOrNested(
        "ProjectSchema", metadata={"nested": False}, data_key="project"
    )
    run_key = fields.String(dump_only=True)
    snapshots = fields.Method("_dump_snapshots", dump_only=True)
    results = fields.Pluck(MetaAnalysisResultSchema, "id", many=True)
    neurostore_url = fields.String(dump_only=True)

    def _dump_snapshots(self, obj):
        results = getattr(obj, "results", None) or []
        entries = []
        for result in results:
            ss_id = getattr(result, "studyset_snapshot_id", None)
            ann_id = getattr(result, "annotation_snapshot_id", None)
            if ss_id is None and ann_id is None:
                continue
            entries.append(
                {
                    "result_id": getattr(result, "id", None),
                    "snapshot_studyset_id": ss_id,
                    "snapshot_annotation_id": ann_id,
                }
            )
        return entries

    @post_dump
    def create_neurostore_url(self, data, **kwargs):
        if self.context.get("info"):
            return data
        if data.get("neurostore_analysis", None) and data["neurostore_analysis"].get(
            "neurostore_id", None
        ):
            data["neurostore_url"] = "/".join(
                [
                    get_ns_base(self.context["settings"]),
                    "analyses",
                    data["neurostore_analysis"]["neurostore_id"],
                ]
            )
        else:
            data["neurostore_url"] = None

        return data


class NeurovaultFileSchema(BaseSchema):
    collection_id = fields.String()
    image_id = fields.String()
    path = fields.String()
    exception = fields.String()
    status = fields.String()
    file = BytesField()
    name = fields.String()
    map_type = fields.String(attribute="value_type")
    url = fields.String(dump_only=True)
    cognitive_contrast_cogatlas = fields.String()
    cognitive_contrast_cogatlas_id = fields.String()
    cognitive_paradigm_cogatlas = fields.String()
    cognitive_paradigm_cogatlas_id = fields.String()

    @pre_load
    def canonicalize_map_type_value(self, data, **kwargs):
        if isinstance(data, dict) and data.get("map_type") is not None:
            data["map_type"] = canonicalize_map_type(data["map_type"])
        return data

    @post_dump
    def humanize_map_type(self, data, **kwargs):
        if "map_type" not in data:
            return data
        data["map_type"] = map_type_label(data.get("map_type"))
        return data

    @post_dump
    def create_neurovault_url(self, data, **kwargs):
        if data.get("image_id", None):
            data["url"] = "/".join([NV_BASE, "images", data["image_id"]])
        else:
            data["url"] = None
        return data


class MetaAnalysisJobRequestSchema(Schema):
    meta_analysis_id = fields.String(required=True)
    no_upload = fields.Boolean(load_default=False)


class MetaAnalysisJobLogSchema(Schema):
    timestamp = fields.Float()
    message = fields.String()


class MetaAnalysisJobResponseSchema(Schema):
    job_id = fields.String()
    meta_analysis_id = fields.String()
    artifact_prefix = fields.String(allow_none=True)
    status = fields.String()
    status_url = fields.String(allow_none=True)
    environment = fields.String()
    no_upload = fields.Boolean()
    start_time = fields.String(allow_none=True)
    output = fields.Dict(allow_none=True)
    logs = fields.List(fields.Nested(MetaAnalysisJobLogSchema), allow_none=True)
    created_at = fields.String(allow_none=True)
    updated_at = fields.String(allow_none=True)


class NeurovaultCollectionSchema(BaseSchema):
    collection_id = fields.String()
    private = fields.Boolean(dump_only=True)
    url = fields.String(dump_only=True)
    files = fields.Nested(
        NeurovaultFileSchema, exclude=("collection_id", "id"), many=True
    )

    @post_dump(pass_original=True)
    def create_neurovault_url(self, data, original, **kwargs):
        # NeuroVault serves an unlisted collection, and its images, only at its private
        # token: /collections/<token> and /images/<token>-<image id>.
        # Once published it is served at its id; the token is kept but no longer linked.
        token = None
        if getattr(original, "private", False):
            token = getattr(original, "private_token", None)
        if token:
            data["url"] = "/".join([NV_BASE, "collections", token])
            for file in data.get("files") or []:
                if file.get("image_id"):
                    file["url"] = "/".join(
                        [NV_BASE, "images", f"{token}-{file['image_id']}"]
                    )
        elif data.get("collection_id", None):
            data["url"] = "/".join([NV_BASE, "collections", data["collection_id"]])
        return data


class NeurostoreStudySchema(BaseSchema):
    neurostore_id = fields.String()
    exception = fields.String()
    traceback = fields.String()
    status = fields.String()
    analyses = fields.Nested("NeurostoreAnalysisSchema", exclude=("id",), many=True)


class NeurostoreAnalysisSchema(BaseSchema):
    neurostore_id = fields.String()
    exception = fields.String()
    traceback = fields.String()
    status = fields.String()


class ProjectSchema(BaseSchema):
    name = fields.String(allow_none=True)
    description = fields.String(allow_none=True)
    type = fields.String(validate=validate.OneOf(["CBMA", "IBMA"]))
    provenance = fields.Dict(allow_none=True)
    tags = StringOrNested(
        TagSchema,
        metadata={"pluck": "name"},
        many=True,
        allow_none=True,
    )
    public = fields.Boolean()
    draft = fields.Boolean()
    neurostore_studyset_id = fields.String(allow_none=True)
    neurostore_annotation_id = fields.String(allow_none=True)
    meta_analyses = StringOrNested(
        MetaAnalysisSchema, metadata={"pluck": "id"}, dump_only=True, many=True
    )
    _meta_analyses = fields.Pluck(
        MetaAnalysisSchema,
        "id",
        data_key="meta_analyses",
        attribute="meta_analyses",
        load_only=True,
        many=True,
    )
    neurostore_study = fields.Nested(
        "NeurostoreStudySchema", exclude=("id",), allow_none=True
    )
    neurostore_url = fields.String(dump_only=True)

    @post_dump
    def create_neurostore_url(self, data, **kwargs):
        if data.get("neurostore_study", None) and data["neurostore_study"].get(
            "neurostore_id", None
        ):
            data["neurostore_url"] = "/".join(
                [
                    get_ns_base(self.context["settings"]),
                    "studies",
                    data["neurostore_study"]["neurostore_id"],
                ]
            )
        else:
            data["neurostore_url"] = None
        return data
