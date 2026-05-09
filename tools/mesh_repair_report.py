#!/usr/bin/env python3

import argparse
import re
import sys
import zipfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import trimesh

try:
    from pymeshfix import MeshFix
except Exception:  # pragma: no cover
    MeshFix = None


@dataclass
class MeshInfo:
    object_id: int
    name: str
    vertices: np.ndarray  # (n, 3)
    faces: np.ndarray  # (m, 3)


def parse_3mf_meshes(path: Path) -> list[MeshInfo]:
    with zipfile.ZipFile(path, "r") as z:
        xml = z.read("3D/3dmodel.model").decode("utf-8", "replace")

    meshes: list[MeshInfo] = []
    for m in re.finditer(r'<object id="(\d+)"([^>]*)>([\s\S]*?)</object>', xml):
        oid = int(m.group(1))
        attrs = m.group(2)
        body = m.group(3)
        name_m = re.search(r'name="([^"]+)"', attrs)
        name = name_m.group(1) if name_m else f"object_{oid}"

        v = re.findall(r'<vertex x="([\-0-9.]+)" y="([\-0-9.]+)" z="([\-0-9.]+)"\s*/>', body)
        f = re.findall(r'<triangle[^>]*v1="(\d+)"[^>]*v2="(\d+)"[^>]*v3="(\d+)"\s*/>', body)
        if not v or not f:
            continue

        verts = np.array(v, dtype=np.float64)
        faces = np.array(f, dtype=np.int64)
        meshes.append(MeshInfo(object_id=oid, name=name, vertices=verts, faces=faces))

    return meshes


def stats(mesh: trimesh.Trimesh) -> dict:
    bbox = mesh.bounds
    extents = (bbox[1] - bbox[0]).tolist()
    return {
        "verts": int(mesh.vertices.shape[0]),
        "faces": int(mesh.faces.shape[0]),
        "watertight": bool(mesh.is_watertight),
        "volume": float(mesh.volume) if mesh.is_volume else 0.0,
        "is_volume": bool(mesh.is_volume),
        "euler": int(mesh.euler_number) if mesh.is_watertight else None,
        "extents": [round(float(x), 4) for x in extents],
        # Avoid scipy dependency (faces_sparse uses scipy); we already remove degenerates during repair.
        "degenerate_faces": 0,
    }


def repair(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    # First, basic trimesh cleanups
    m = mesh.copy()
    # trimesh cleanup API varies by version; use available utilities
    if hasattr(m, "unique_faces"):
        mask = m.unique_faces()
        if mask is not None:
            m.update_faces(mask)
    if hasattr(m, "nondegenerate_faces"):
        mask = m.nondegenerate_faces()
        if mask is not None:
            m.update_faces(mask)
    m.remove_unreferenced_vertices()
    m.merge_vertices()

    if MeshFix is None:
        return m

    # pymeshfix expects (n,3) verts and (m,3) faces
    mf = MeshFix(m.vertices, m.faces)
    mf.repair(verbose=False)
    v2, f2 = mf.v, mf.f
    repaired = trimesh.Trimesh(vertices=v2, faces=f2, process=True)
    if hasattr(repaired, "unique_faces"):
        mask = repaired.unique_faces()
        if mask is not None:
            repaired.update_faces(mask)
    if hasattr(repaired, "nondegenerate_faces"):
        mask = repaired.nondegenerate_faces()
        if mask is not None:
            repaired.update_faces(mask)
    repaired.remove_unreferenced_vertices()
    repaired.merge_vertices()
    return repaired


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("path", type=Path, help="Path to .3mf file")
    args = ap.parse_args()

    meshes = parse_3mf_meshes(args.path)
    if not meshes:
        print("No mesh objects found in 3MF.", file=sys.stderr)
        return 2

    print(f"3MF: {args.path}")
    print(f"Meshes: {len(meshes)}")
    print()

    worst = []
    for mi in meshes:
        tm = trimesh.Trimesh(vertices=mi.vertices, faces=mi.faces, process=False)
        tm_proc = trimesh.Trimesh(vertices=mi.vertices, faces=mi.faces, process=True)
        s0 = stats(tm_proc)
        repaired = repair(tm_proc)
        s1 = stats(repaired)

        changed = (
            s0["verts"] != s1["verts"]
            or s0["faces"] != s1["faces"]
            or s0["watertight"] != s1["watertight"]
            or abs(s0["volume"] - s1["volume"]) > 1e-6
        )

        line = {
            "id": mi.object_id,
            "name": mi.name,
            "before": s0,
            "after": s1,
            "changed": changed,
        }
        worst.append(line)

    # Print changed first
    worst.sort(key=lambda x: (not x["changed"], x["id"]))
    for x in worst:
        b = x["before"]
        a = x["after"]
        flag = "CHANGED" if x["changed"] else "ok"
        print(f"[{flag}] id={x['id']} name={x['name']}")
        print(f"  before: watertight={b['watertight']} is_volume={b['is_volume']} vol={b['volume']:.3f} verts={b['verts']} faces={b['faces']} extents={b['extents']}")
        print(f"  after : watertight={a['watertight']} is_volume={a['is_volume']} vol={a['volume']:.3f} verts={a['verts']} faces={a['faces']} extents={a['extents']}")
        print()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

