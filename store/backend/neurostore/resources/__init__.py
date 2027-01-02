from neurostore.resources import data_views
from neurostore.resources.analysis_queries import AnalysisQueriesView, AnalysisTermsView
from neurostore.resources.public_queries import QueryView
from neurostore.resources.agent_activity import (
    AgentActivitySummariesView,
    AgentActivityView,
)
from neurostore.resources.api_keys import ApiKeysView
from neurostore.resources.data import *  # noqa: F401,F403
from neurostore.resources.neurostore_studyset_releases import (
    NeurostoreStudysetReleasesView,
)
from neurostore.resources.pipeline import (
    PipelineConfigsView,
    PipelineEmbeddingsView,
    PipelineStudyResultsView,
    PipelinesView,
)
from neurostore.resources.review import (
    ReviewAssignmentsView,
    ReviewBundlesView,
    ReviewExportsView,
    ReviewExportView,
    ReviewImportsView,
    ReviewMeView,
    ReviewOpsView,
    ReviewSourcesView,
    ReviewersView,
    ReviewsView,
    SourceReviewsView,
)
from neurostore.resources.study_schema_uploads import StudySchemaUploadsView
from neurostore.resources.users import UsersView

__all__ = [
    *data_views.__all__,
    "UsersView",
    "AgentActivityView",
    "AgentActivitySummariesView",
    "ApiKeysView",
    "AnalysisQueriesView",
    "AnalysisTermsView",
    "QueryView",
    "PipelinesView",
    "PipelineConfigsView",
    "PipelineStudyResultsView",
    "PipelineEmbeddingsView",
    "NeurostoreStudysetReleasesView",
    "StudySchemaUploadsView",
    "ReviewSourcesView",
    "ReviewersView",
    "ReviewAssignmentsView",
    "ReviewMeView",
    "ReviewBundlesView",
    "SourceReviewsView",
    "ReviewsView",
    "ReviewOpsView",
    "ReviewImportsView",
    "ReviewExportView",
    "ReviewExportsView",
]


def iter_request_body_validation_skip_rules():
    for name in __all__:
        resource = globals().get(name)
        if resource is None:
            continue
        for rule in getattr(resource, "request_body_validation_skip", ()):
            yield rule
