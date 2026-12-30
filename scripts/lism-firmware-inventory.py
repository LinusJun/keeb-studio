#!/usr/bin/env python3
"""Read the pinned LisM build DTS files; never modify firmware or devices.

This is a strict reader of Zephyr's emitted DTS, not a general DTS parser.
Unknown behavior arities, nonnumeric parameters, layout changes or differing
central defaults fail before an inventory is written.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path


def block(text, name):
    hit = re.search(r"(?m)^\s*" + re.escape(name) + r"\s*\{", text)
    if not hit:
        raise ValueError(f"Missing DTS node: {name}")
    start = hit.end()
    depth = 1
    for i in range(start, len(text)):
        depth += (text[i] == "{") - (text[i] == "}")
        if depth == 0:
            return text[start:i]
    raise ValueError(f"Unclosed DTS node: {name}")


def number(text, prop, default=None):
    hit = re.search(r"(?m)^\s*" + re.escape(prop) + r"\s*=\s*<\s*([^>]+)>\s*;", text)
    return int(hit[1].strip(), 0) if hit else default


def string(text, prop, default=None):
    hit = re.search(r"(?m)^\s*" + re.escape(prop) + r'\s*=\s*"([^"]*)"\s*;', text)
    return hit[1] if hit else default


def array(text, prop):
    hit = re.search(r"(?m)^\s*" + re.escape(prop) + r"\s*=\s*<([^>]+)>\s*;", text)
    return [int(x, 0) for x in hit[1].split()] if hit else []


def read_dts(path):
    text = path.read_text()
    arities = {}
    bodies = {}
    for hit in re.finditer(r"(?m)^\s*([a-zA-Z_][\w]*):\s*([\w,@-]+)\s*\{([^{}]*)\};", text):
        arity = number(hit[3], "#binding-cells")
        if arity is not None:
            arities[hit[1]] = arity
            bodies[hit[1]] = hit[3]

    def bindings(node):
        hit = re.search(r"(?m)^\s*bindings\s*=\s*<([^;]+);", node)
        if not hit:
            raise ValueError("Missing bindings")
        raw = hit[1].replace(">", " ").replace("<", " ").replace(",", " ")
        result = []
        for item in re.finditer(r"&([\w]+)\s*([^&]*)", raw):
            alias = item[1]
            params = [int(x, 0) for x in item[2].split()]
            if alias not in arities or len(params) != arities[alias]:
                raise ValueError(f"Unknown/mismatched behavior arity: {alias} {params}")
            if not all(0 <= n <= 0xFFFFFFFF for n in params):
                raise ValueError(f"Parameter outside uint32: {alias}")
            result.append({"behavior": alias, "params": params})
        if not result:
            raise ValueError("Empty bindings")
        return result

    keymap = block(text, "keymap")
    layers = []
    for layer_id in range(8):
        node = block(keymap, "default_layer" if layer_id == 0 else f"layer_{layer_id}")
        values = bindings(node)
        if len(values) != 58:
            raise ValueError(f"Layer {layer_id} has {len(values)} positions")
        layers.append({"id": layer_id, "name": string(node, "display-name"),
                       "status": string(node, "status", "okay"), "bindings": values})
    combos = []
    for hit in re.finditer(r"(?m)^\s*([\w]+)\s*\{([^{}]*)\};", block(text, "combos")):
        node = hit[2]
        values = bindings(node)
        if len(values) != 1:
            raise ValueError("A combo must contain exactly one behavior")
        positions = array(node, "key-positions")
        layer_ids = array(node, "layers")
        if not positions or not all(0 <= p < 58 for p in positions):
            raise ValueError(f"Invalid positions for {hit[1]}")
        if not layer_ids or not all(0 <= n < 8 for n in layer_ids):
            raise ValueError(f"Explicit layer scope required for {hit[1]}")
        combos.append({"source_name": hit[1], "positions": positions, "layers": layer_ids,
                       "binding": values[0], "timeout_ms": number(node, "timeout-ms", 50),
                       "require_prior_idle_ms": number(node, "require-prior-idle-ms", -1),
                       "slow_release": bool(re.search(r"(?m)^\s*slow-release\s*;", node))})
    if len(combos) != 23 or sum(c["layers"] == [1] for c in combos) != 5:
        raise ValueError("Expected current 23 combos, including five Game combos")
    hold_taps = {}
    for alias in ("mt", "lt"):
        node = bodies[alias]
        hold_taps[alias] = {
            "flavor": string(node, "flavor"),
            "tapping_term_ms": number(node, "tapping-term-ms"),
            "quick_tap_ms": number(node, "quick-tap-ms", -1),
            "require_prior_idle_ms": number(node, "require-prior-idle-ms", -1),
            "hold_trigger_key_positions": array(node, "hold-trigger-key-positions"),
            **{p.replace("-", "_"): bool(re.search(r"(?m)^\s*" + p + r"\s*;", node))
               for p in ("retro-tap", "hold-while-undecided", "hold-while-undecided-linger", "hold-trigger-on-release")},
        }
    return {"layers": layers, "combos": combos, "hold_taps": hold_taps,
            "binding_arities": {alias: arities[alias] for alias in sorted({b["behavior"] for l in layers for b in l["bindings"]})}}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    base = args.project.resolve()
    artifacts = base / "lism-ble-studio-r25-usb/artifacts"
    paths = {role: artifacts / f"{role}.dts" for role in ("home","work","right")}
    # Defaults omitted in emitted DTS come from the pinned bindings, not the web demo.
    zmk = base / "prospector169-touch-20261018/workspace/zmk/app/dts/bindings"
    combo_schema = (zmk / "zmk,combos.yaml").read_text()
    ht_schema = (zmk / "behaviors/zmk,behavior-hold-tap.yaml").read_text()
    if not re.search(r"timeout-ms:\s+type: int\s+default: 50", combo_schema):
        raise ValueError("Combo timeout binding default changed")
    for prop in ("quick-tap-ms", "require-prior-idle-ms"):
        if not re.search(prop + r":\s+type: int\s+default: -1", ht_schema):
            raise ValueError(f"Hold-tap binding default changed: {prop}")
    inventories = {role: read_dts(path) for role, path in paths.items()}
    expected = inventories["home"]
    for role, inventory in inventories.items():
        if inventory != expected:
            raise ValueError(f"Defaults differ: Home versus {role}")
    output = {
        "format": "lism-firmware-inventory", "version": 1,
        "purpose": "read-only adaptation evidence; not a device backup or import file",
        "hardware_validated": False,
        "sources": {role: {"path": str(path.relative_to(base)), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()} for role, path in paths.items()},
        "checks": {"central_defaults_equal": True, "layer_definitions": 8, "bindings_per_layer": 58, "total_bindings": 464, "combos": 23, "game_combos": 5,
                   "reserved_layer_ids": [l["id"] for l in expected["layers"] if l["status"] != "okay"]},
        "position_groups": [
            {"name": "body_layout_including_module_placeholders", "start": 0, "count": 42},
            {"name": "left_4waystick", "start": 42, "count": 4, "labels": ["up", "right", "down", "left"]},
            {"name": "jp19", "start": 46, "count": 6, "labels": ["up", "down", "left", "right", "press", "sprint"]},
            {"name": "circlepad", "start": 52, "count": 6, "labels": ["up", "down", "left", "right", "reserved_no_physical_press", "sprint"]},
        ],
        **expected,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(output["checks"], ensure_ascii=False))


if __name__ == "__main__":
    main()
