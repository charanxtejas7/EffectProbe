"""Example tools file: python effectprobe.py run --tools examples/my_tools.py
Each tool is fn(box, **args). Use box.p("name") for paths inside the sandbox
and box.db() for the sandbox SQLite connection."""
from effectprobe import Tool

def set_title(b, text): open(b.p("title.txt"), "w").write(text)
def get_title(b): return open(b.p("title.txt")).read()

TOOLS = [
    Tool("get_title", get_title, dict(ro=1, des=0, idem=1), [{}]),
    Tool("set_title", set_title, dict(ro=0, des=1, idem=1), [dict(text="A"), dict(text="B")]),
]
