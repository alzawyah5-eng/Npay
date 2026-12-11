"""Import navigation and semantic content from Npay's two local design exports."""
import argparse
import json
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


def name(node):
    return node.tag.rsplit("}", 1)[-1]


def words(node):
    return [text for child in node.iter() if name(child) == "text"
            if (text := "".join(child.itertext()).strip())]


def semantic_screen(svg):
    nodes = list(ET.fromstring(svg))
    parts = []
    for i, node in enumerate(nodes):
        tag, a = name(node), node.attrib
        if tag == "g" and "data-go" in a:
            label = a.get("aria-label") or " ".join(words(node))
            parts.append(dict(kind="action", label=label, to=a["data-go"], text=words(node)))
        if tag != "text" or float(a["y"]) < 108:
            continue
        label = "".join(node.itertext()).strip()
        if not label:
            continue
        x = float(a["x"])
        after = nodes[i+1:i+3]
        if x == 20 and len(after) == 2 and name(after[0]) == "rect" and name(after[1]) == "text" and after[0].get("height") == "45":
            parts.append(dict(kind="field", label=label, value="".join(after[1].itertext()).strip()))
        elif x == 34 and i and name(nodes[i-1]) == "rect" and nodes[i-1].get("height") == "45":
            continue
        elif x == 20 and after and name(after[0]) == "text" and after[0].get("y") == a.get("y"):
            parts.append(dict(kind="row", label=label, value="".join(after[0].itertext()).strip()))
        elif a.get("text-anchor") == "end" and parts and parts[-1].get("value") == label:
            continue
        elif label.startswith("STEP "):
            parts.append(dict(kind="step", label=label))
        elif x == 60 and parts and parts[-1]["kind"] == "note" and not a.get("font-weight") == "700":
            parts[-1]["body"] = (parts[-1]["body"] + " " + label).strip()
        elif x == 60:
            parts.append(dict(kind="note", label=label, body=""))
        else:
            parts.append(dict(kind="text",label=label))
    return parts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("html", type=Path)
    args = parser.parse_args()
    html = args.html.read_text(encoding="utf-8-sig")
    pages, _ = json.JSONDecoder().raw_decode(html.split("const screens=", 1)[1])
    ids = {p["id"] for p in pages}
    if len(ids) != len(pages):
        raise ValueError("Duplicate screen")
    out = {}
    with zipfile.ZipFile(args.zip) as designs:
        for p in pages:
            svg = designs.read("screens/" + p["id"] + ".svg").decode("utf-8-sig")
            content = semantic_screen(svg)
            if semantic_screen(p["svg"]) != content:
                raise ValueError("ZIP and HTML disagree on " + p["id"])
            if any(link["target"] not in ids for link in p["links"]):
                raise ValueError("Broken link on " + p["id"])
            out[p["id"]] = dict(title=p["title"], group=p["group"], subtitle=p["function"], content=content)
    dest = Path(__file__).resolve().parents[1] / "assets/design/agent_practice.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Imported {len(out)} verified screens")


if __name__ == "__main__":
    main()

