from neurostore.review.core.record_follow import marks


def test_removed_entities_keep_the_order_they_had_before():
    ids = [f"analysis#{n:02d}" for n in reversed(range(12))]
    before = {
        "analyses": [{"local_id": i, "stable_id": f"s-{i}"} for i in ids],
        "coordinate_sets": [],
    }
    after = {"analyses": [before["analyses"][0]], "coordinate_sets": []}

    assert marks(before, after) == [(f"entity:{i}", "removed") for i in ids[1:]]


def test_a_rekeyed_set_is_edited_not_removed():
    before = {
        "analyses": [],
        "coordinate_sets": [
            {"local_id": "k1", "stable_id": "s1"},
            {"local_id": "k0", "stable_id": "s0"},
        ],
    }
    after = {"analyses": [], "coordinate_sets": [{"local_id": "k2", "stable_id": "s1"}]}

    assert marks(before, after) == [
        ("slot:k2:analyses", "edited"),
        ("entity:k0", "removed"),
    ]
