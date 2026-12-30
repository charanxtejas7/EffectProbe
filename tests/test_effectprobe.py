import json, os, subprocess, sys, tempfile, unittest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import effectprobe as ep

def idx(r, name): return [t["name"] for t in r["tools"]].index(name)

class Demo(unittest.TestCase):
    @classmethod
    def setUpClass(cls): cls.r = ep.run(ep.demo_tools(), 12)
    def tool(s, n): return s.r["tools"][idx(s.r, n)]
    def sc(s, a, b): return s.r["matrix"]["score"][idx(s.r, a)][idx(s.r, b)]
    def test_read_only_tools_match(s):
        for n in ("read_file", "db_select"): s.assertEqual(s.tool(n)["drift"], [])
    def test_write_file_is_destructive(s): s.assertTrue(s.tool("write_file")["observed"]["des"])
    def test_append_log_not_idempotent(s): s.assertFalse(s.tool("append_log")["observed"]["idem"])
    def test_inverse_makes_update_reversible(s): s.assertTrue(s.tool("db_update_balance")["observed"]["rev"])
    def test_external_tool_not_probed(s):
        s.assertIsNone(s.tool("stripe_charge")["observed"]); s.assertIsNone(s.sc("stripe_charge", "read_file"))
    def test_read_write_same_file_conflicts(s): s.assertGreater(s.sc("read_file", "write_file"), 0)
    def test_reads_commute(s): s.assertEqual(s.sc("read_file", "db_select"), 0)
    def test_additive_updates_commute(s): s.assertEqual(s.sc("db_update_balance", "db_update_balance"), 0)
    def test_matrix_symmetric(s):
        m = s.r["matrix"]["score"]; s.assertTrue(all(m[i][j] == m[j][i] for i in range(len(m)) for j in range(len(m))))

class Cli(unittest.TestCase):
    def test_ci_fails_on_mismatch_and_passes_when_clean(s):
        rep = os.path.join(tempfile.mkdtemp(), "r.json")
        run = lambda *a: subprocess.run([sys.executable, os.path.join(ROOT, "effectprobe.py"), *a], capture_output=True, text=True)
        s.assertEqual(run("run", "--out", rep).returncode, 0); s.assertEqual(run("ci", "--in", rep).returncode, 1)
        r = json.load(open(rep))
        for t in r["tools"]: t["drift"] = []
        json.dump(r, open(rep, "w")); s.assertEqual(run("ci", "--in", rep).returncode, 0)

class Mcp(unittest.TestCase):
    def test_mcp_server_labels_are_checked(s):
        cmd = f'{sys.executable} {os.path.join(ROOT, "demo_mcp_server.py")}'
        r = ep.run(ep.mcp_tools(cmd, os.path.join(ROOT, "examples", "mcp_samples.json")), 12)
        t = {x["name"]: x for x in r["tools"]}
        s.assertEqual(t["read_file"]["drift"], []); s.assertTrue(t["write_file"]["drift"]); s.assertTrue(t["append_log"]["drift"])

class Try(unittest.TestCase):
    def test_try_pair(s):
        T = ep.demo_tools(); w = {"tool": "write_file", "args": {"path": "a.txt", "text": "v2"}}
        s.assertFalse(ep.try_pair(T, {"tool": "read_file", "args": {"path": "a.txt"}}, w)["same"])
        s.assertTrue(ep.try_pair(T, {"tool": "read_file", "args": {"path": "a.txt"}}, {"tool": "db_select", "args": {}})["same"])
        with s.assertRaises(ValueError): ep.try_pair(T, {"tool": "stripe_charge", "args": {}}, w)

if __name__ == "__main__": unittest.main()
