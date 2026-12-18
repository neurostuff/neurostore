from neurostore.review.core.record_follow import marks


def test_removed_entities_keep_the_order_they_had_before():
    ids = [f"analysis#{n:02d}" for n in range(12)]
    before = {
        "analyses": [{"local_id": i, "stable_id": f"s-{i}"} for i in ids],
        "coordinate_sets": [],
    }
    after = {"analyses": [before["analyses"][0]], "coordinate_sets": []}

    assert marks(before, after) == [(f"entity:{i}", "removed") for i in ids[1:]]
