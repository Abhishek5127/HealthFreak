import unittest

from classifier import ClassifyContext, classify, is_candidate_road, is_running_ground_spot


class TestPythonCourseClassifier(unittest.TestCase):
    def test_always_hidden_highways(self):
        for hw in ("motorway", "trunk", "motorway_link", "trunk_link", "construction", "proposed"):
            self.assertIsNone(
                classify({"highway": hw}, ClassifyContext(inside_park_polygon=True, distinct_users_last_365d=100))
            )

    def test_sidewalk_and_crossing_hidden(self):
        self.assertIsNone(
            classify({"highway": "footway", "footway": "sidewalk"}, ClassifyContext(inside_park_polygon=True))
        )
        self.assertIsNone(
            classify({"highway": "footway", "footway": "crossing"}, ClassifyContext(inside_park_polygon=True))
        )

    def test_private_access_rules(self):
        self.assertIsNone(classify({"highway": "footway", "access": "private"}, ClassifyContext(inside_park_polygon=True)))
        res = classify(
            {"highway": "footway", "access": "private", "foot": "yes"},
            ClassifyContext(inside_park_polygon=True),
        )
        self.assertIsNotNone(res)
        self.assertEqual(res.tier, "park")

    def test_park_connected_length_rule(self):
        self.assertIsNone(
            classify({"highway": "path"}, ClassifyContext(inside_park_polygon=True, connected_group_length_m=180))
        )
        res = classify({"highway": "path"}, ClassifyContext(inside_park_polygon=True, connected_group_length_m=210))
        self.assertEqual(res.tier, "park")

    def test_leisure_track_rules(self):
        self.assertEqual(classify({"leisure": "track"}).tier, "track")
        self.assertEqual(classify({"leisure": "track", "sport": "athletics"}).tier, "track")
        self.assertIsNone(classify({"leisure": "track", "sport": "horse_racing"}))
        self.assertEqual(classify({"leisure": "track", "sport": "horse_racing;running"}).tier, "track")

    def test_popular_thresholds(self):
        self.assertIsNone(classify({"highway": "residential"}, ClassifyContext(distinct_users_last_365d=2)))
        self.assertEqual(classify({"highway": "residential"}, ClassifyContext(distinct_users_last_365d=3)).tier, "popular")
        self.assertIsNone(classify({"highway": "primary"}, ClassifyContext(distinct_users_last_365d=4)))
        self.assertEqual(classify({"highway": "primary"}, ClassifyContext(distinct_users_last_365d=5)).tier, "popular")

    def test_candidate_and_spot_helpers(self):
        self.assertTrue(is_candidate_road({"highway": "residential"}))
        self.assertFalse(is_candidate_road({"highway": "motorway"}))
        self.assertTrue(is_running_ground_spot({"leisure": "park", "name": "Subhash Udyan"}))
        self.assertFalse(is_running_ground_spot({"leisure": "park", "access": "no"}))


if __name__ == "__main__":
    unittest.main()
