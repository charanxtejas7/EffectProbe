import io, json, os, shutil, sys, tempfile, threading, unittest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import effectprobe as ep

class ApiExtensionsDirectTest(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp()
        self.dash_dir = os.path.join(self.tmpdir, "dashboard")
        os.makedirs(self.dash_dir, exist_ok=True)
        with open(os.path.join(self.dash_dir, "index.html"), "w", encoding="utf-8") as f:
            f.write('<!DOCTYPE html><html><head><meta name="ep-token" content="__EP_TOKEN__"></head><body></body></html>')

    def tearDown(self):
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_save_and_get_history(self):
        dummy_rep = {
            "version": 1,
            "samples": 2,
            "tools": [
                {"name": "read_file", "declared": {}, "observed": {}, "drift": []},
                {"name": "write_file", "declared": {}, "observed": {}, "drift": ["destroys existing data"]}
            ],
            "matrix": {"score": [[0, 0.5], [0.5, 0]], "n": [[4, 4], [4, 4]]}
        }
        entry = ep.save_history_entry(self.tmpdir, dummy_rep, "Run Alpha")
        self.assertEqual(entry["name"], "Run Alpha")
        self.assertEqual(entry["tools_count"], 2)
        self.assertEqual(entry["drift_count"], 1)
        self.assertEqual(entry["conflict_count"], 1)

        hp = os.path.join(self.tmpdir, "history.json")
        self.assertTrue(os.path.isfile(hp))
        with open(hp, "r", encoding="utf-8") as f:
            loaded = json.load(f)
        self.assertEqual(len(loaded), 1)
        self.assertEqual(loaded[0]["id"], entry["id"])

    def test_run_with_progress_and_cancel(self):
        tools = ep.demo_tools()[:2]
        events = []
        def on_prog(evt, data):
            events.append((evt, data))

        # Test normal execution with streaming callbacks
        rep = ep.run(tools, 2, on_progress=on_prog)
        self.assertIn("version", rep)
        event_types = [e[0] for e in events]
        self.assertIn("start", event_types)
        self.assertIn("tool", event_types)
        self.assertIn("pair", event_types)
        self.assertIn("complete", event_types)

        # Test cancellation
        cancel_evt = threading.Event()
        cancel_evt.set()
        with self.assertRaises(ep.CancelledError):
            ep.run(tools, 2, cancel_event=cancel_evt)

if __name__ == "__main__":
    unittest.main()
