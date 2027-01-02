from urllib.parse import urljoin

from requests import Session

from neurosynth_compose.agent_activity import forwarded_headers


class LiveServerSession(Session):
    def __init__(self, prefix_url):
        self.prefix_url = prefix_url
        super(LiveServerSession, self).__init__()

    def request(self, method, url, *args, **kwargs):
        url = urljoin(self.prefix_url, url)
        return super(LiveServerSession, self).request(method, url, *args, **kwargs)


def _declared_agent_headers():
    try:
        from connexion import request

        return forwarded_headers(request.headers)
    except RuntimeError:
        return {}


def neurostore_session(access_token, neurostore_api_url):
    ns_ses = LiveServerSession(prefix_url=neurostore_api_url)

    auth = {"Authorization": access_token}
    ns_ses.headers.update(auth)
    ns_ses.headers.update(_declared_agent_headers())

    return ns_ses
