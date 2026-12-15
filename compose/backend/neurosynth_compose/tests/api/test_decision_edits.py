"""Decision edits (ADR 0026): a person's changes to decisions a tool made on a project,
recorded by the website when the tool keeps edits, and read by the tool before its next
push."""

from neurosynth_compose.models import AgentActivity, DecisionEdit
from neurosynth_compose.tests.api.test_agent_activity import (  # noqa: F401 (fixtures)
    agent_client,
    signer,
)
from neurosynth_compose.tests.request_utils import Client

MANAGED = {"by": "synthesizer", "parts": ["curation", "annotation"], "keeps": "edits"}

STUDY_EDIT = {
    "kind": "study",
    "item": {"stub_id": "6b1c0e1a-stub", "pmid": "12345"},
    "before": {
        "column_id": "col-screening",
        "column": "Screening",
        "exclusion_tag_id": "synthesizer_abstract_E1",
        "exclusion": "Not an fMRI study",
    },
    "after": {
        "column_id": "col-included",
        "column": "Included",
        "exclusion_tag_id": None,
        "exclusion": None,
    },
    "decided_by": "synthesizer",
    "note": "It is fMRI: see the methods.",
}

ANALYSIS_EDIT = {
    "kind": "analysis",
    "item": {"analysis_id": "an-1", "study_id": "st-1", "column": "reappraisal"},
    "before": {"included": True},
    "after": {"included": False},
    "decided_by": "synthesizer",
}


def _project(client):
    resp = client.post(
        "/api/projects",
        data={"name": "a pushed review", "provenance": {"managed": MANAGED}},
    )
    assert resp.status_code == 200, resp.json()
    return resp.json()["id"]


def _url(project_id):
    return f"/api/projects/{project_id}/decision-edits"


def test_the_owner_records_edits_and_reads_them_back_oldest_first(
    auth_client, session
):
    project_id = _project(auth_client)

    posted = auth_client.post(_url(project_id), data={"edits": [STUDY_EDIT]})
    assert posted.status_code == 200, posted.json()
    [first] = posted.json()["results"]
    assert first["user_id"] == "user1-id"
    assert first["project_id"] == project_id
    assert first["created_at"]
    assert {k: first[k] for k in STUDY_EDIT} == STUDY_EDIT

    second = auth_client.post(_url(project_id), data={"edits": [ANALYSIS_EDIT]})
    assert second.status_code == 200, second.json()

    listed = auth_client.get(_url(project_id))
    assert listed.status_code == 200
    body = listed.json()
    assert body["metadata"]["total_count"] == 2
    assert [e["kind"] for e in body["results"]] == ["study", "analysis"]

    analyses = auth_client.get(_url(project_id) + "?kind=analysis").json()["results"]
    assert [e["item"] for e in analyses] == [ANALYSIS_EDIT["item"]]

    since = auth_client.get(
        _url(project_id), params={"since": first["created_at"]}
    ).json()["results"]
    assert [e["kind"] for e in since] == ["analysis"]


def test_a_withdrawal_is_a_later_edit_and_nothing_is_overwritten(auth_client, session):
    project_id = _project(auth_client)
    back = dict(
        ANALYSIS_EDIT, before=ANALYSIS_EDIT["after"], after=ANALYSIS_EDIT["before"]
    )

    resp = auth_client.post(_url(project_id), data={"edits": [ANALYSIS_EDIT, back]})

    assert resp.status_code == 200, resp.json()
    rows = (
        session.query(DecisionEdit)
        .filter_by(project_id=project_id)
        .order_by(DecisionEdit.id)
        .all()
    )
    assert [r.after for r in rows] == [{"included": False}, {"included": True}]


def test_only_the_owner_can_read_or_record(auth_clients, app, session):
    owner, other = auth_clients[0], auth_clients[1]
    project_id = _project(owner)
    anonymous = Client(token=None, asgi_app=app.asgi_app)

    assert other.post(_url(project_id), data={"edits": [STUDY_EDIT]}).status_code == 403
    assert other.get(_url(project_id)).status_code == 403
    assert anonymous.get(_url(project_id)).status_code == 401
    assert owner.get(_url("no-such-project")).status_code == 404
    assert session.query(DecisionEdit).count() == 0


def test_malformed_edits_are_refused(auth_client, session):
    project_id = _project(auth_client)

    def status(edits):
        return auth_client.post(_url(project_id), data={"edits": edits}).status_code

    assert status([]) in (400, 422)
    assert status([dict(STUDY_EDIT, kind="coordinates")]) in (400, 422)
    assert status([{k: v for k, v in STUDY_EDIT.items() if k != "after"}]) in (400, 422)
    assert status([dict(STUDY_EDIT, item={"pmid": "1", "pad": "x" * 3000})]) == 422
    assert status([dict(STUDY_EDIT, note="x" * 2001)]) in (400, 422)
    assert session.query(DecisionEdit).count() == 0


def test_the_website_records_and_the_pushing_agent_reads(
    agent_client, signer, mock_add_users, session  # noqa: F811
):
    """The website records with the owner's sign-in (a browser write in the activity
    record); the tool reads them back with the owner's agent token before it pushes."""
    browser = agent_client(
        "user1-id", aud=signer.settings["AUTH0_API_AUDIENCE"], azp="frontend-id"
    )
    project_id = _project(browser)

    assert browser.post(_url(project_id), data={"edits": [STUDY_EDIT]}).status_code == 200

    [row] = (
        session.query(AgentActivity)
        .filter(AgentActivity.path == _url(project_id))
        .all()
    )
    assert (row.record_type, row.record_id, row.channel) == (
        "projects",
        project_id,
        "browser",
    )
    read = agent_client("user1-id").get(_url(project_id))
    assert read.status_code == 200
    [edit] = read.json()["results"]
    assert edit["item"] == STUDY_EDIT["item"]
    # A person's edit, which the tool may learn from; named by username, not Auth0 id.
    assert (edit["channel"], edit["username"]) == ("browser", "user1")


def test_an_agents_edits_say_so(agent_client, signer, mock_add_users, session):  # noqa: F811
    """An agent can record decisions too (a reviewer, later); the channel tells a tool
    that they are not a person's, so it does not learn from them."""
    agent = agent_client("user1-id")
    project_id = _project(agent)

    posted = agent.post(_url(project_id), data={"edits": [ANALYSIS_EDIT]})

    assert posted.status_code == 200, posted.json()
    assert posted.json()["results"][0]["channel"] == "agent-app"
    assert session.query(DecisionEdit).filter_by(project_id=project_id).one().channel == (
        "agent-app"
    )


def test_another_users_id_is_never_served_only_their_username(
    auth_client, mock_add_users, session
):
    """An edit someone else made (an admin, say) is served with their username, never their
    Auth0 id."""
    project_id = _project(auth_client)
    auth_client.post(_url(project_id), data={"edits": [STUDY_EDIT]})
    session.query(DecisionEdit).filter_by(project_id=project_id).update(
        {"user_id": "user2-id"}
    )
    session.commit()

    [edit] = auth_client.get(_url(project_id)).json()["results"]
    assert (edit["user_id"], edit["username"]) == (None, "user2")


def test_a_projects_edits_go_with_it(auth_client, session):
    project_id = _project(auth_client)
    auth_client.post(_url(project_id), data={"edits": [STUDY_EDIT, ANALYSIS_EDIT]})

    assert auth_client.delete(f"/api/projects/{project_id}").status_code == 204

    session.expire_all()
    assert session.query(DecisionEdit).filter_by(project_id=project_id).count() == 0
