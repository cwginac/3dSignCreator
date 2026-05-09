/* global JSZip, earcut, opentype */

// Minimal 3MF exporter: produces two objects (base + raised) and a build item
// referencing a components object. Geometry is generated from DOM layout and
// fonts/SVGs to approximate the on-screen sign.

const export3mf = (function () {
	const NS_3MF = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";

	function clamp(n, a, b) {
		return Math.max(a, Math.min(b, n));
	}

	function signedArea(points) {
		// points: [{x,y}, ...], closed or open
		let a = 0;
		for (let i = 0, n = points.length; i < n; i++) {
			const p = points[i];
			const q = points[(i + 1) % n];
			a += p.x * q.y - q.x * p.y;
		}
		return a / 2;
	}

	function pointInPolygonStrict(pt, poly) {
		// Standard ray-cast point-in-polygon. Boundary behavior is undefined; this
		// is used with points that are guaranteed interior to *some* ring (so they
		// won't fall exactly on another ring's edge except in degenerate cases).
		let inside = false;
		for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
			const xi = poly[i].x, yi = poly[i].y;
			const xj = poly[j].x, yj = poly[j].y;
			const intersect = ((yi > pt.y) !== (yj > pt.y)) &&
				(pt.x < (xj - xi) * (pt.y - yi) / (yj - yi + 1e-12) + xi);
			if (intersect) inside = !inside;
		}
		return inside;
	}

	// Backwards-compatible alias for callers that still expect pointInPolygon.
	const pointInPolygon = pointInPolygonStrict;

	function polylineLength(points) {
		let len = 0;
		for (let i = 1; i < points.length; i++) {
			const dx = points[i].x - points[i - 1].x;
			const dy = points[i].y - points[i - 1].y;
			len += Math.hypot(dx, dy);
		}
		return len;
	}

	function cleanRing(points, eps = 1e-6) {
		// Pass 1: drop exact duplicates and the closing-vertex echo.
		const dedup = [];
		for (const p of points) {
			const last = dedup[dedup.length - 1];
			if (!last || Math.hypot(p.x - last.x, p.y - last.y) > eps) dedup.push(p);
		}
		if (dedup.length >= 3) {
			const first = dedup[0];
			const last = dedup[dedup.length - 1];
			if (Math.hypot(first.x - last.x, first.y - last.y) <= eps) dedup.pop();
		}
		if (dedup.length < 3) return dedup;

		// Pass 2: drop collinear vertices. Earcut occasionally drops a triangle when
		// three consecutive flattened-curve points are nearly collinear, which leaves
		// open boundary edges in the cap. Removing such "filler" vertices fixes that
		// without changing the polygon shape (cross-product threshold scales with the
		// adjacent edge lengths, so it auto-tunes to the local feature size).
		const out = [];
		const n = dedup.length;
		for (let i = 0; i < n; i++) {
			const prev = out.length ? out[out.length - 1] : dedup[(i - 1 + n) % n];
			const cur = dedup[i];
			const next = dedup[(i + 1) % n];
			const ax = cur.x - prev.x, ay = cur.y - prev.y;
			const bx = next.x - cur.x, by = next.y - cur.y;
			const cross = ax * by - ay * bx;
			const la = Math.hypot(ax, ay);
			const lb = Math.hypot(bx, by);
			// Treat as collinear when |cross| / (|a| * |b|) (≈ sin θ) is below 1e-7.
			if (la > eps && lb > eps && Math.abs(cross) <= 1e-7 * la * lb) continue;
			out.push(cur);
		}
		// Final wrap-around pass: the very first point may itself be collinear with
		// the new last and second points after rotation.
		if (out.length >= 3) {
			const prev = out[out.length - 1];
			const cur = out[0];
			const next = out[1];
			const ax = cur.x - prev.x, ay = cur.y - prev.y;
			const bx = next.x - cur.x, by = next.y - cur.y;
			const cross = ax * by - ay * bx;
			const la = Math.hypot(ax, ay);
			const lb = Math.hypot(bx, by);
			if (la > eps && lb > eps && Math.abs(cross) <= 1e-7 * la * lb) {
				out.shift();
			}
		}
		return out.length >= 3 ? out : dedup;
	}

	function flattenCubic(p0, p1, p2, p3, flatness, out) {
		// De Casteljau subdivision, adaptive
		const stack = [{ p0, p1, p2, p3, depth: 0 }];
		const maxDepth = 12;
		while (stack.length) {
			const seg = stack.pop();
			const { p0, p1, p2, p3, depth } = seg;
			// approximate flatness via control polygon
			const ux = 3 * p1.x - 2 * p0.x - p3.x;
			const uy = 3 * p1.y - 2 * p0.y - p3.y;
			const vx = 3 * p2.x - 2 * p3.x - p0.x;
			const vy = 3 * p2.y - 2 * p3.y - p0.y;
			const du = ux * ux + uy * uy;
			const dv = vx * vx + vy * vy;
			if (Math.max(du, dv) <= flatness * flatness || depth >= maxDepth) {
				out.push({ x: p3.x, y: p3.y });
				continue;
			}
			// subdivide
			const p01 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
			const p12 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
			const p23 = { x: (p2.x + p3.x) / 2, y: (p2.y + p3.y) / 2 };
			const p012 = { x: (p01.x + p12.x) / 2, y: (p01.y + p12.y) / 2 };
			const p123 = { x: (p12.x + p23.x) / 2, y: (p12.y + p23.y) / 2 };
			const p0123 = { x: (p012.x + p123.x) / 2, y: (p012.y + p123.y) / 2 };

			stack.push({ p0: p0123, p1: p123, p2: p23, p3, depth: depth + 1 });
			stack.push({ p0, p1: p01, p2: p012, p3: p0123, depth: depth + 1 });
		}
	}

	function flattenQuadratic(p0, p1, p2, flatness, out) {
		const stack = [{ p0, p1, p2, depth: 0 }];
		const maxDepth = 12;
		while (stack.length) {
			const seg = stack.pop();
			const { p0, p1, p2, depth } = seg;
			const ux = 2 * p1.x - p0.x - p2.x;
			const uy = 2 * p1.y - p0.y - p2.y;
			if ((ux * ux + uy * uy) <= flatness * flatness || depth >= maxDepth) {
				out.push({ x: p2.x, y: p2.y });
				continue;
			}
			const p01 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
			const p12 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
			const p012 = { x: (p01.x + p12.x) / 2, y: (p01.y + p12.y) / 2 };
			stack.push({ p0: p012, p1: p12, p2, depth: depth + 1 });
			stack.push({ p0, p1: p01, p2: p012, depth: depth + 1 });
		}
	}

	function interiorPointOfRing(ring) {
		// Returns a point that is provably inside `ring` AND very close to its
		// boundary. The "near-boundary" property is critical for hole classification:
		// nested holes are strictly inside their parent and away from the parent's
		// edges, so a near-edge point of an outer ring is *not* inside any hole.
		// (Earcut-centroid approaches fail here, because earcut on an outer ring
		// without hole info covers the entire region — including the hole — and the
		// largest triangle's centroid can land inside the hole.)
		if (!ring || ring.length < 3) return null;
		const a = signedArea(ring);
		if (Math.abs(a) < 1e-9) return null;
		const ccw = a > 0;
		// Offsets shrink across passes so heavily concave rings still find a valid
		// midpoint near an edge that doesn't immediately run into another edge.
		for (let pass = 0; pass < 4; pass++) {
			const eps = 1e-3 * Math.pow(0.1, pass);
			for (let i = 0; i < ring.length; i++) {
				const p = ring[i];
				const q = ring[(i + 1) % ring.length];
				const dx = q.x - p.x;
				const dy = q.y - p.y;
				const len = Math.hypot(dx, dy);
				if (len < 1e-6) continue;
				// Inward normal: CCW => left of edge dir = (-dy, dx); CW => right = (dy, -dx).
				const nx = (ccw ? -dy : dy) / len;
				const ny = (ccw ? dx : -dx) / len;
				const pt = {
					x: (p.x + q.x) / 2 + nx * eps,
					y: (p.y + q.y) / 2 + ny * eps
				};
				if (pointInPolygonStrict(pt, ring)) return pt;
			}
		}
		// Last-resort fallbacks (should rarely trigger).
		const flat = [];
		for (const p of ring) flat.push(p.x, p.y);
		let idx;
		try { idx = earcut(flat, [], 2); } catch (e) { idx = null; }
		if (!idx || idx.length < 3) {
			let sx = 0, sy = 0;
			for (const p of ring) { sx += p.x; sy += p.y; }
			return { x: sx / ring.length, y: sy / ring.length };
		}
		let bestArea = -1;
		let best = null;
		for (let i = 0; i < idx.length; i += 3) {
			const a = ring[idx[i]];
			const b = ring[idx[i + 1]];
			const c = ring[idx[i + 2]];
			const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) * 0.5;
			if (area > bestArea) {
				bestArea = area;
				best = {
					x: (a.x + b.x + c.x) / 3,
					y: (a.y + b.y + c.y) / 3
				};
			}
		}
		return best;
	}

	function classifyContoursIntoShapes(rawContours, opts = {}) {
		// Robust replacement for `normalizeContoursToHoles`. Classifies a flat list
		// of contours into "shapes": [{ outer, holes: [...] }, ...] using even/odd
		// parent-depth on a guaranteed interior point per ring.
		//
		// Why this is correct: the test point of a ring is provably inside the ring
		// itself, so it cannot lie on any other ring's *interior boundary* unless two
		// rings overlap (which would already be a degenerate font). Counting how many
		// other rings contain that interior point gives the topological depth: 0 = top
		// outer, 1 = hole, 2 = island within hole, etc.
		const minArea = opts.minArea != null ? opts.minArea : 1e-6;
		const cleaned = [];
		for (const raw of rawContours) {
			const c = cleanRing(raw);
			if (c.length < 3) continue;
			const area = Math.abs(signedArea(c));
			if (area < minArea) continue;
			cleaned.push({ ring: c, area });
		}
		if (!cleaned.length) return [];

		for (const r of cleaned) r.interior = interiorPointOfRing(r.ring);

		// Compute depth per ring. A ring's depth is the number of other rings that
		// strictly contain its interior point.
		for (let i = 0; i < cleaned.length; i++) {
			let d = 0;
			const pt = cleaned[i].interior;
			if (!pt) { cleaned[i].depth = 0; continue; }
			for (let j = 0; j < cleaned.length; j++) {
				if (i === j) continue;
				if (pointInPolygonStrict(pt, cleaned[j].ring)) d++;
			}
			cleaned[i].depth = d;
		}

		// Force orientation: outers (even depth) → CCW; holes (odd depth) → CW.
		for (const r of cleaned) {
			const wantCCW = (r.depth % 2) === 0;
			const a = signedArea(r.ring);
			if ((wantCCW && a < 0) || (!wantCCW && a > 0)) {
				r.ring = r.ring.slice().reverse();
			}
		}

		// Group: each odd-depth ring becomes a hole of the smallest-area even-depth
		// ring that contains its interior point. Even-depth rings become outers.
		const outers = cleaned
			.map((r, i) => ({ r, i }))
			.filter((x) => (x.r.depth % 2) === 0);
		const shapesByOuter = new Map();
		for (const { r, i } of outers) shapesByOuter.set(i, { outer: r.ring, holes: [] });

		for (let i = 0; i < cleaned.length; i++) {
			if ((cleaned[i].depth % 2) === 0) continue;
			const pt = cleaned[i].interior;
			if (!pt) continue;
			let bestK = -1;
			let bestArea = Infinity;
			for (const { r, i: k } of outers) {
				if (k === i) continue;
				if (pointInPolygonStrict(pt, r.ring)) {
					if (r.area < bestArea) {
						bestArea = r.area;
						bestK = k;
					}
				}
			}
			if (bestK >= 0) shapesByOuter.get(bestK).holes.push(cleaned[i].ring);
			// If no parent: drop the ring (it's malformed input).
		}

		return Array.from(shapesByOuter.values());
	}

	function commandsToContours(commands, { flatness = 0.75 } = {}) {
		const contours = [];
		let cur = [];
		let pen = { x: 0, y: 0 };
		let start = null;
		for (const cmd of commands) {
			if (cmd.type === "M") {
				if (cur.length >= 3) contours.push(cur);
				cur = [{ x: cmd.x, y: cmd.y }];
				pen = { x: cmd.x, y: cmd.y };
				start = { x: cmd.x, y: cmd.y };
			} else if (cmd.type === "L") {
				cur.push({ x: cmd.x, y: cmd.y });
				pen = { x: cmd.x, y: cmd.y };
			} else if (cmd.type === "C") {
				flattenCubic(
					pen,
					{ x: cmd.x1, y: cmd.y1 },
					{ x: cmd.x2, y: cmd.y2 },
					{ x: cmd.x, y: cmd.y },
					flatness,
					cur
				);
				pen = { x: cmd.x, y: cmd.y };
			} else if (cmd.type === "Q") {
				flattenQuadratic(
					pen,
					{ x: cmd.x1, y: cmd.y1 },
					{ x: cmd.x, y: cmd.y },
					flatness,
					cur
				);
				pen = { x: cmd.x, y: cmd.y };
			} else if (cmd.type === "Z") {
				if (start && (pen.x !== start.x || pen.y !== start.y)) {
					cur.push({ x: start.x, y: start.y });
				}
				if (cur.length >= 3) contours.push(cur);
				cur = [];
				start = null;
			}
		}
		if (cur.length >= 3) contours.push(cur);
		// remove duplicate last point if same as first
		for (let i = 0; i < contours.length; i++) {
			const c = contours[i];
			if (c.length > 3) {
				const a = c[0], b = c[c.length - 1];
				if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) {
					contours[i] = c.slice(0, -1);
				}
			}
		}
		return contours;
	}

	function normalizeContoursToHoles(contours) {
		// Returns { outer: [contour], holesByOuter: Map(index->holes[]) }
		// Determine orientation by signed area; treat positive as outer (CCW) by convention.
		const enriched = contours
			.map((c) => ({ c, area: signedArea(c) }))
			.filter((x) => Math.abs(x.area) > 1e-6 && polylineLength(x.c) > 1e-3);

		// Ensure outers are CCW, holes are CW
		for (const e of enriched) {
			const isCCW = e.area > 0;
			// We'll later classify; just normalize by making CCW positive.
			e.cNorm = isCCW ? e.c : e.c.slice().reverse();
			e.areaNorm = Math.abs(e.area);
			e.originalCCW = isCCW;
		}

		// classify by containment: a contour is a hole if it's contained in some other contour.
		const outers = [];
		const holes = [];
		for (const e of enriched) {
			// Use a vertex as the test point. Our point-in-poly test treats boundary points
			// as inside, which is important for font outlines where rings can share points
			// very closely due to flattening/quantization.
			const pt = e.cNorm[0];
			let containerIndex = -1;
			let containerArea = Infinity;
			for (let i = 0; i < enriched.length; i++) {
				const other = enriched[i];
				if (other === e) continue;
				if (pointInPolygon(pt, other.cNorm)) {
					if (other.areaNorm < containerArea) {
						containerArea = other.areaNorm;
						containerIndex = i;
					}
				}
			}
			if (containerIndex === -1) {
				outers.push(e);
			} else {
				holes.push({ e, containerIndex });
			}
		}

		// Build index mapping from enriched indices for outers.
		const outerSet = new Set(outers.map((o) => o));
		const outerList = outers.map((o) => o.cNorm);
		const holesByOuter = new Map();

		// Need to map containerIndex in enriched to outerList index. We'll do by object identity.
		for (const h of holes) {
			const container = enriched[h.containerIndex];
			if (!outerSet.has(container)) {
				// if container isn't an outer (nested holes), skip for now
				continue;
			}
			const outerIdx = outers.indexOf(container);
			if (outerIdx < 0) continue;
			if (!holesByOuter.has(outerIdx)) holesByOuter.set(outerIdx, []);
			// holes should be CW for earcut hole rings (orientation doesn't matter to earcut,
			// but we'll keep consistent)
			holesByOuter.get(outerIdx).push(h.e.cNorm.slice().reverse());
		}
		return { outers: outerList, holesByOuter };
	}

	function groupContoursByWinding(contours) {
		// Prefer font winding to classify holes vs outers.
		const rings = contours
			.map((c) => cleanRing(c))
			.filter((c) => c.length >= 3 && polylineLength(c) > 1e-3)
			.map((c) => ({ c, area: signedArea(c) }))
			.filter((r) => Math.abs(r.area) > 1e-6);

		let outers = rings.filter((r) => r.area > 0);
		let holes = rings.filter((r) => r.area < 0);

		if (!outers.length && rings.length) {
			// Fallback: pick the largest ring as an outer.
			const sorted = [...rings].sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
			outers = [sorted[0]];
			holes = sorted.slice(1);
		}

		// Normalize orientation: outers CCW, holes CW.
		for (const o of outers) if (o.area < 0) o.c = o.c.slice().reverse();
		for (const h of holes) if (h.area > 0) h.c = h.c.slice().reverse();

		const outerList = outers.map((o) => o.c);
		const holesByOuter = new Map();
		for (const h of holes) {
			const pt = h.c[0];
			let best = -1;
			let bestArea = Infinity;
			for (let i = 0; i < outers.length; i++) {
				const o = outers[i];
				if (pointInPolygon(pt, o.c)) {
					const a = Math.abs(o.area);
					if (a < bestArea) {
						bestArea = a;
						best = i;
					}
				}
			}
			if (best !== -1) {
				if (!holesByOuter.has(best)) holesByOuter.set(best, []);
				holesByOuter.get(best).push(h.c);
			}
		}

		return { outers: outerList, holesByOuter };
	}

	function earcutTriangulate(outer, holes) {
		const vertices = [];
		const holesIdx = [];
		let idx = 0;
		for (const p of outer) {
			vertices.push(p.x, p.y);
			idx++;
		}
		for (const h of holes) {
			holesIdx.push(idx);
			for (const p of h) {
				vertices.push(p.x, p.y);
				idx++;
			}
		}
		const indices = earcut(vertices, holesIdx, 2);
		return { vertices, indices };
	}

	function addTri(mesh, a, b, c) {
		mesh.triangles.push([a, b, c]);
	}

	function meshNew() {
		return { vertices: [], triangles: [] };
	}

	function meshAddVertex(mesh, v) {
		mesh.vertices.push(v);
		return mesh.vertices.length - 1;
	}

	function extrudePolygonToMesh(outer, holes, { z0 = 0, z1 = 1, flipY = false } = {}) {
		// outer/holes in XY plane, z0 bottom, z1 top.
		let outerClean = cleanRing(outer);
		let holesClean = (holes || []).map((h) => cleanRing(h)).filter((h) => h.length >= 3);
		if (outerClean.length < 3) return null;

		// Normalize ring windings so the wall topology is consistent regardless
		// of how callers passed the rings: outer must be CCW, holes must be CW.
		// With this normalization, walking a->b around any ring keeps "empty
		// space" on the same side (right), so wall triangles use a single
		// winding rule for both outer and holes (essential for a manifold mesh).
		if (signedArea(outerClean) < 0) outerClean = outerClean.slice().reverse();
		holesClean = holesClean.map((h) => (signedArea(h) > 0 ? h.slice().reverse() : h));

		const { vertices, indices } = earcutTriangulate(outerClean, holesClean);
		if (!indices || indices.length < 3) {
			// Triangulation failed (often due to degenerate/self-intersecting rings).
			// Skip this shape rather than emitting an open/non-manifold mesh.
			return null;
		}

		const mesh = meshNew();

		// build top and bottom vertex arrays
		const topIdx = [];
		const botIdx = [];
		for (let i = 0; i < vertices.length; i += 2) {
			const x = vertices[i];
			const y = flipY ? -vertices[i + 1] : vertices[i + 1];
			botIdx.push(meshAddVertex(mesh, { x, y, z: z0 }));
			topIdx.push(meshAddVertex(mesh, { x, y, z: z1 }));
		}

		// top face (same winding as earcut output)
		for (let i = 0; i < indices.length; i += 3) {
			addTri(mesh, topIdx[indices[i]], topIdx[indices[i + 1]], topIdx[indices[i + 2]]);
		}
		// bottom face (reverse winding)
		for (let i = 0; i < indices.length; i += 3) {
			addTri(mesh, botIdx[indices[i + 2]], botIdx[indices[i + 1]], botIdx[indices[i]]);
		}

		// Add side walls. Outer (CCW) and holes (CW) both have "empty space" on
		// the right of walking direction, so the same triangle winding produces
		// outward-facing normals for both, and shares edges with the caps in
		// opposite directions (manifold).
		function addWallsByRange(start, count) {
			for (let i = 0; i < count; i++) {
				const a = start + i;
				const b = start + ((i + 1) % count);
				const ia0 = botIdx[a];
				const ib0 = botIdx[b];
				const ia1 = topIdx[a];
				const ib1 = topIdx[b];
				addTri(mesh, ia0, ib0, ib1);
				addTri(mesh, ia0, ib1, ia1);
			}
		}

		let cursor = 0;
		addWallsByRange(cursor, outerClean.length);
		cursor += outerClean.length;
		for (const h of holesClean) {
			addWallsByRange(cursor, h.length);
			cursor += h.length;
		}

		return mesh;
	}

	function meshMerge(into, other) {
		if (!other || !other.vertices || !other.triangles) return;
		const base = into.vertices.length;
		for (const v of other.vertices) into.vertices.push(v);
		for (const t of other.triangles) into.triangles.push([t[0] + base, t[1] + base, t[2] + base]);
	}

	function meshSignedVolume(mesh) {
		// Signed volume via summing tetrahedra to origin.
		let v = 0;
		const verts = mesh.vertices;
		for (const [a, b, c] of mesh.triangles) {
			const ax = verts[a].x, ay = verts[a].y, az = verts[a].z;
			const bx = verts[b].x, by = verts[b].y, bz = verts[b].z;
			const cx = verts[c].x, cy = verts[c].y, cz = verts[c].z;
			v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
		}
		return v / 6;
	}

	function meshFlipWinding(mesh, triIndices = null) {
		if (!mesh || !mesh.triangles) return;
		if (!triIndices) {
			for (let i = 0; i < mesh.triangles.length; i++) {
				const t = mesh.triangles[i];
				mesh.triangles[i] = [t[0], t[2], t[1]];
			}
			return;
		}
		for (const i of triIndices) {
			const t = mesh.triangles[i];
			mesh.triangles[i] = [t[0], t[2], t[1]];
		}
	}

	function meshSignedVolumeForTris(mesh, triIndices) {
		let v = 0;
		const verts = mesh.vertices;
		for (const ti of triIndices) {
			const [a, b, c] = mesh.triangles[ti];
			const ax = verts[a].x, ay = verts[a].y, az = verts[a].z;
			const bx = verts[b].x, by = verts[b].y, bz = verts[b].z;
			const cx = verts[c].x, cy = verts[c].y, cz = verts[c].z;
			v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
		}
		return v / 6;
	}

	function meshConnectedComponents(mesh) {
		// Returns Map<rootVertex, triIndices[]> for the mesh. Connectivity is by
		// shared vertex index in triangles.
		const n = mesh.vertices.length;
		const parent = new Array(n);
		for (let i = 0; i < n; i++) parent[i] = i;
		function find(x) {
			while (parent[x] !== x) {
				parent[x] = parent[parent[x]];
				x = parent[x];
			}
			return x;
		}
		function union(a, b) {
			const ra = find(a), rb = find(b);
			if (ra !== rb) parent[ra] = rb;
		}
		for (const [a, b, c] of mesh.triangles) {
			union(a, b);
			union(b, c);
		}
		const groups = new Map();
		for (let i = 0; i < mesh.triangles.length; i++) {
			const r = find(mesh.triangles[i][0]);
			if (!groups.has(r)) groups.set(r, []);
			groups.get(r).push(i);
		}
		return groups;
	}

	function verifyMesh(mesh, opts = {}) {
		// Returns { ok, errors[], stats: {...} }. The exporter uses this to refuse
		// to emit broken geometry, and the self-test uses it to validate exports
		// without requiring a slicer to import them.
		const errors = [];
		if (!mesh || !mesh.vertices || !mesh.triangles) {
			return { ok: false, errors: ["mesh missing"], stats: {} };
		}
		const V = mesh.vertices;
		const F = mesh.triangles;
		if (!F.length) return { ok: false, errors: ["mesh has no triangles"], stats: {} };

		// Edge usage: every directed edge a→b must appear exactly once across the mesh,
		// AND its reverse b→a must also appear exactly once. That is the manifoldness
		// criterion that slicers care about.
		const dirCount = new Map();
		let degenerate = 0;
		let duplicateTris = 0;
		const triKeys = new Set();

		for (let i = 0; i < F.length; i++) {
			const [a, b, c] = F[i];
			if (a === b || b === c || c === a) { degenerate++; continue; }
			const pa = V[a], pb = V[b], pc = V[c];
			const ux = pb.x - pa.x, uy = pb.y - pa.y, uz = pb.z - pa.z;
			const vx = pc.x - pa.x, vy = pc.y - pa.y, vz = pc.z - pa.z;
			const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
			if (nx * nx + ny * ny + nz * nz < 1e-22) { degenerate++; continue; }

			const key = [a, b, c].sort((x, y) => x - y).join(",");
			if (triKeys.has(key)) duplicateTris++;
			triKeys.add(key);

			for (const [i0, i1] of [[a, b], [b, c], [c, a]]) {
				const k = `${i0}-${i1}`;
				dirCount.set(k, (dirCount.get(k) || 0) + 1);
			}
		}

		let dupDirected = 0;
		let openEdges = 0;
		let badPaired = 0;
		const seen = new Set();
		for (const [k, n] of dirCount.entries()) {
			if (n > 1) dupDirected += n - 1;
			const [a, b] = k.split("-").map(Number);
			const minK = a < b ? `${a}|${b}` : `${b}|${a}`;
			if (seen.has(minK)) continue;
			seen.add(minK);
			const fwd = dirCount.get(`${a}-${b}`) || 0;
			const rev = dirCount.get(`${b}-${a}`) || 0;
			if (fwd === 1 && rev === 1) continue;
			if (fwd + rev === 1) openEdges++;
			else badPaired++;
		}

		// Per-component signed volume must be positive.
		const groups = meshConnectedComponents(mesh);
		const componentVolumes = [];
		let badComponents = 0;
		for (const triIdxs of groups.values()) {
			const v = meshSignedVolumeForTris(mesh, triIdxs);
			componentVolumes.push(v);
			if (v <= 1e-9) badComponents++;
		}

		if (degenerate > 0) errors.push(`${degenerate} degenerate triangles`);
		if (duplicateTris > 0) errors.push(`${duplicateTris} duplicate triangles`);
		if (dupDirected > 0) errors.push(`${dupDirected} duplicate directed edges`);
		if (openEdges > 0) errors.push(`${openEdges} boundary (open) edges`);
		if (badPaired > 0) errors.push(`${badPaired} non-manifold edges (T-junctions or shared by >2 faces)`);
		if (badComponents > 0) errors.push(`${badComponents} component(s) with non-positive signed volume`);

		const totalVol = meshSignedVolume(mesh);
		const ok = errors.length === 0 && totalVol > 0;
		if (!ok && totalVol <= 0) errors.push(`total signed volume non-positive: ${totalVol.toFixed(4)}`);

		return {
			ok: ok && (opts.allowOpen ? true : openEdges === 0),
			errors,
			stats: {
				verts: V.length,
				tris: F.length,
				volume: totalVol,
				components: groups.size,
				componentVolumes,
				degenerate,
				duplicateTris,
				openEdges,
				badPaired,
				dupDirected
			}
		};
	}

	function meshEnsurePositiveVolume(mesh) {
		// Important: slicers can flag meshes as "non-manifold" when a single object contains
		// multiple disconnected solids with inconsistent winding. Flipping the entire mesh
		// is not enough; we need to make each connected component have consistent (positive)
		// signed volume.
		if (!mesh || !mesh.vertices || !mesh.triangles || mesh.triangles.length < 4) return mesh;

		const n = mesh.vertices.length;
		const parent = new Array(n);
		const rank = new Array(n).fill(0);
		for (let i = 0; i < n; i++) parent[i] = i;
		function find(x) {
			while (parent[x] !== x) {
				parent[x] = parent[parent[x]];
				x = parent[x];
			}
			return x;
		}
		function union(a, b) {
			let ra = find(a), rb = find(b);
			if (ra === rb) return;
			if (rank[ra] < rank[rb]) parent[ra] = rb;
			else if (rank[ra] > rank[rb]) parent[rb] = ra;
			else {
				parent[rb] = ra;
				rank[ra]++;
			}
		}
		// Build connectivity by triangle edges.
		for (const [a, b, c] of mesh.triangles) {
			union(a, b);
			union(b, c);
			union(c, a);
		}

		// Group triangle indices by component.
		const trisByRoot = new Map();
		for (let i = 0; i < mesh.triangles.length; i++) {
			const [a] = mesh.triangles[i];
			const r = find(a);
			if (!trisByRoot.has(r)) trisByRoot.set(r, []);
			trisByRoot.get(r).push(i);
		}

		for (const triIdxs of trisByRoot.values()) {
			const vol = meshSignedVolumeForTris(mesh, triIdxs);
			if (vol < 0) meshFlipWinding(mesh, triIdxs);
			else if (Math.abs(vol) < 1e-8) {
				// If the component volume is near zero, it likely has mixed winding.
				// Flip and keep the orientation that increases |volume|.
				meshFlipWinding(mesh, triIdxs);
				const vol2 = meshSignedVolumeForTris(mesh, triIdxs);
				if (Math.abs(vol2) < Math.abs(vol)) meshFlipWinding(mesh, triIdxs); // revert
			}
		}
		return mesh;
	}

	function roundedRectContour(w, h, r, segments = 12) {
		const rr = clamp(r, 0, Math.min(w, h) / 2);
		const pts = [];
		const cx0 = rr, cx1 = w - rr;
		const cy0 = rr, cy1 = h - rr;
		function arc(cx, cy, a0, a1) {
			for (let i = 0; i <= segments; i++) {
				const t = i / segments;
				const a = a0 + (a1 - a0) * t;
				pts.push({ x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) });
			}
		}
		arc(cx1, cy0, -Math.PI / 2, 0);
		arc(cx1, cy1, 0, Math.PI / 2);
		arc(cx0, cy1, Math.PI / 2, Math.PI);
		arc(cx0, cy0, Math.PI, (3 * Math.PI) / 2);
		return pts;
	}

	function parseCssPx(val) {
		if (!val) return 0;
		const n = Number(String(val).replace("px", "").trim());
		return Number.isFinite(n) ? n : 0;
	}

	const EXPORT_MAX_MM_KEY = "d3signcreator_exportMaxMm";
	const EXPORT_MAX_MM_LEGACY_KEY = "signmaker_exportMaxMm";

	function getExportMaxMmDefault() {
		try {
			const raw =
				window.localStorage.getItem(EXPORT_MAX_MM_KEY) ??
				window.localStorage.getItem(EXPORT_MAX_MM_LEGACY_KEY);
			const n = Number(raw);
			return Number.isFinite(n) && n > 0 ? n : 175;
		} catch {
			return 175;
		}
	}

	function getPxPerMmFromPrompt(signRectPx) {
		// Default scale to fit within Bambu A1 Mini usable max dimension.
		const defaultMaxMm = getExportMaxMmDefault();
		const maxPx = Math.max(signRectPx.width, signRectPx.height);
		// If the UI has a max size set, use it silently (no prompt). Fallback to prompt.
		const uiMax = Number(document.getElementById("exportMaxMm")?.value || defaultMaxMm);
		let maxMm = clamp(Number.isFinite(uiMax) ? uiMax : defaultMaxMm, 10, 5000);
		if (!document.getElementById("exportMaxMm")) {
			const maxStr = window.prompt("Export max size in mm (fits max(width,height)).", String(defaultMaxMm));
			maxMm = clamp(Number(maxStr || defaultMaxMm), 10, 5000);
		}
		return maxPx / maxMm; // pxPerMm
	}

	function promptHeights() {
		const baseThickness = clamp(Number(window.prompt("Base thickness (mm).", "3.0") || 3.0), 0.5, 50);
		const embossHeight = clamp(Number(window.prompt("Emboss/raise height (mm).", "0.8") || 0.8), 0.1, 20);
		return { baseThickness, embossHeight };
	}

	// Bambu Studio can flag component assemblies as non-manifold when parts touch/intersect.
	// A tiny Z gap avoids coplanar/touching surfaces while remaining visually identical.
	const RAISED_Z_GAP_MM = 0.01;
	// Make the printable base slightly larger than the visible sign outline so
	// the white border doesn't sit exactly on the base edge.
	const BASE_PLATE_MARGIN_MM = 0.8;
	// Countersink OD begins this far past the inner edge of the white border ring (toward sign center).
	const COUNTERSINK_INSET_BEYOND_WHITE_MM = 5.0;

	function fontFileForFamily(family) {
		const f = (family || "").toLowerCase();
		// Map CSS families used by the app to local font files.
		if (f.includes("arrows one")) return "fonts/roadgeek_2005_arrows_1-webfont.ttf";
		if (f.includes("arrows two")) return "fonts/roadgeek_2005_arrows_2-webfont.ttf";
		if (f.includes("series em")) return "fonts/roadgeek_2005_series_em-webfont.ttf";
		if (f.includes("series e")) return "fonts/roadgeek_2005_series_e-webfont.ttf";
		if (f.includes("series d")) return "fonts/roadgeek_2005_series_d-webfont.ttf";
		if (f.includes("series c")) return "fonts/roadgeek_2005_series_c-webfont.ttf";
		if (f.includes("mittelschrift")) return "fonts/roadgeek_2005_mittelschrift-webfont.ttf";
		if (f.includes("parks")) return "fonts/roadgeek_2005_old_parks-webfont.ttf";
		// fallback to Series E
		return "fonts/roadgeek_2005_series_e-webfont.ttf";
	}

	async function loadFont(url) {
		return new Promise((resolve, reject) => {
			opentype.load(url, (err, font) => {
				if (err) reject(err);
				else resolve(font);
			});
		});
	}

	function getTextNodesForElement(el) {
		const out = [];
		for (const node of el.childNodes) {
			if (node.nodeType === Node.TEXT_NODE) {
				const t = node.textContent || "";
				if (t.trim().length) out.push({ type: "text", text: t });
			} else if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR") {
				out.push({ type: "br" });
			} else if (node.nodeType === Node.ELEMENT_NODE) {
				out.push({ type: "element", el: node });
			}
		}
		return out;
	}

	function buildContoursForText(font, text, fontSizePx, xPx, yBaselinePx) {
		// yBaselinePx is baseline in px; opentype uses y up, browser uses y down.
		const path = font.getPath(text, xPx, yBaselinePx, fontSizePx);
		return commandsToContours(path.commands, { flatness: Math.max(0.35, fontSizePx / 30) });
	}

	function shapesToMesh(shapes, { z0, z1, pxPerMm, originPx, flipY } = {}) {
		// Single source of truth for converting classified shapes (each {outer,holes})
		// in pixel space into a watertight 3D mesh in millimeters.
		const merged = meshNew();
		for (const sh of shapes) {
			const outer = sh.outer.map((p) => ({
				x: (p.x - originPx.x) / pxPerMm,
				y: (p.y - originPx.y) / pxPerMm
			}));
			const holes = sh.holes.map((ring) =>
				ring.map((p) => ({
					x: (p.x - originPx.x) / pxPerMm,
					y: (p.y - originPx.y) / pxPerMm
				}))
			);
			const m = extrudePolygonToMesh(outer, holes, { z0, z1, flipY });
			if (m) meshMerge(merged, m);
		}
		return merged;
	}

	function glyphToMesh(font, glyph, penX, yBaseline, fontSizePx, opts) {
		// Build a manifold mesh for a single glyph at (penX, yBaseline) in page-px
		// space. Returns null for empty/degenerate glyphs (e.g. space).
		const { z0, z1, pxPerMm, originPx, flipY } = opts;
		if (!glyph || !glyph.getPath) return null;
		const path = glyph.getPath(penX, yBaseline, fontSizePx);
		const flatness = Math.max(0.35, fontSizePx / 30);
		const contours = commandsToContours(path.commands, { flatness });
		if (!contours.length) return null;
		const shapes = classifyContoursIntoShapes(contours);
		if (!shapes.length) return null;
		const mesh = shapesToMesh(shapes, { z0, z1, pxPerMm, originPx, flipY });
		if (!mesh.vertices.length || !mesh.triangles.length) return null;
		meshEnsurePositiveVolume(mesh);
		return mesh;
	}

	function elementTextToRaisedMesh(el, signRect, { embossHeight, baseThickness, pxPerMm }, fontCache) {
		const style = window.getComputedStyle(el);
		const family = style.fontFamily || "Series E";
		const fontSizePx = parseCssPx(style.fontSize);
		const align = style.textAlign || "left";
		const fontUrl = fontFileForFamily(family);

		const rect = el.getBoundingClientRect();
		const paddingTop = parseCssPx(style.paddingTop);
		const paddingLeft = parseCssPx(style.paddingLeft);
		const paddingRight = parseCssPx(style.paddingRight);

		const lines = (el.textContent || "").split("\n");
		if (!lines.length) return null;

		return (async () => {
			if (!fontCache.has(fontUrl)) fontCache.set(fontUrl, await loadFont(fontUrl));
			const font = fontCache.get(fontUrl);

			const isControlText = el.classList && el.classList.contains("controlText");
			const glyphMeshes = [];
			const mergedMesh = meshNew();
			let cursorY = rect.top + paddingTop;
			const lineHeightPx = parseCssPx(style.lineHeight) || fontSizePx * 1.2;

			for (const line of lines) {
				const lineTrim = line.replace(/\s+$/g, "");
				if (!lineTrim.length) {
					cursorY += lineHeightPx;
					continue;
				}

				// Estimate x start based on align
				let xStart = rect.left + paddingLeft;
				const textWidth = font.getAdvanceWidth(lineTrim, fontSizePx);
				const available = rect.width - paddingLeft - paddingRight;
				if (align === "center") xStart = rect.left + paddingLeft + (available - textWidth) / 2;
				if (align === "right") xStart = rect.right - paddingRight - textWidth;

				// Baseline approximation: use font ascender
				const yBaseline = cursorY + fontSizePx * 0.85;

				// Extrude per-glyph: each glyph is its own watertight mesh built via
				// the robust pipeline (commands → contours → classified shapes → extrude).
				const glyphs = font.stringToGlyphs(lineTrim);
				let penX = xStart;
				let prevGlyph = null;
				const glyphOpts = {
					z0: 0,
					z1: embossHeight,
					pxPerMm,
					originPx: { x: signRect.left, y: signRect.top },
					flipY: true
				};
				for (const glyph of glyphs) {
					if (!glyph) continue;
					if (prevGlyph) {
						penX += font.getKerningValue(prevGlyph, glyph) * (fontSizePx / font.unitsPerEm);
					}
					const gMesh = glyphToMesh(font, glyph, penX, yBaseline, fontSizePx, glyphOpts);
					if (gMesh) {
						if (isControlText) glyphMeshes.push(gMesh);
						else meshMerge(mergedMesh, gMesh);
					}
					penX += glyph.advanceWidth ? (glyph.advanceWidth * (fontSizePx / font.unitsPerEm)) : font.getAdvanceWidth(glyph.unicode ? String.fromCharCode(glyph.unicode) : " ", fontSizePx);
					prevGlyph = glyph;
				}
				cursorY += lineHeightPx;
			}

			return isControlText ? glyphMeshes : mergedMesh;
		})();
	}

	function elementBorderToRaisedMesh(el, signRect, { embossHeight, baseThickness, pxPerMm }) {
		const style = window.getComputedStyle(el);
		const bw = parseCssPx(style.borderTopWidth);
		if (bw <= 0.1) return null;
		const radius = parseCssPx(style.borderTopLeftRadius);

		const rect = el.getBoundingClientRect();
		const w = rect.width / pxPerMm;
		const h = rect.height / pxPerMm;
		const r = radius / pxPerMm;
		const outer = roundedRectContour(w, h, r, 14);
		const inner = roundedRectContour(Math.max(0.1, w - 2 * (bw / pxPerMm)), Math.max(0.1, h - 2 * (bw / pxPerMm)), Math.max(0, r - (bw / pxPerMm)), 14)
			.map((p) => ({ x: p.x + (bw / pxPerMm), y: p.y + (bw / pxPerMm) }));

		// Translate to sign origin and invert Y
		const tx = (rect.left - signRect.left) / pxPerMm;
		const ty = (rect.top - signRect.top) / pxPerMm;
		const outerT = outer.map((p) => ({ x: p.x + tx, y: p.y + ty }));
		const innerT = inner.map((p) => ({ x: p.x + tx, y: p.y + ty }));

		const m = extrudePolygonToMesh(outerT, [innerT], { z0: 0, z1: embossHeight, flipY: true });
		if (m && m.vertices.length && m.triangles.length) meshEnsurePositiveVolume(m);
		return m;
	}

	function svgElementToContours(svgEl, { flatnessPx = 1.0 } = {}) {
		// Collect <path> elements only (good enough for the shield artwork files used here)
		const paths = Array.from(svgEl.querySelectorAll("path"));
		const contours = [];
		for (const p of paths) {
			const d = p.getAttribute("d");
			if (!d) continue;
			const tmp = document.createElementNS("http://www.w3.org/2000/svg", "path");
			tmp.setAttribute("d", d);
			// Sample path length
			const total = tmp.getTotalLength();
			const step = clamp(flatnessPx, 0.25, 5);
			const n = Math.max(8, Math.ceil(total / step));
			const pts = [];
			for (let i = 0; i < n; i++) {
				const pt = tmp.getPointAtLength((total * i) / n);
				pts.push({ x: pt.x, y: pt.y });
			}
			if (pts.length >= 3) contours.push(pts);
		}
		return contours;
	}

	async function objectTagToRaisedMesh(objectEl, signRect, { embossHeight, baseThickness, pxPerMm }) {
		const rect = objectEl.getBoundingClientRect();
		let svgDoc = null;
		try {
			svgDoc = objectEl.contentDocument;
		} catch (e) {
			svgDoc = null;
		}
		if (!svgDoc) return null;
		const svg = svgDoc.querySelector("svg");
		if (!svg) return null;

		// Map SVG viewBox coords to displayed box
		const vb = svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : null;
		const vbW = vb ? vb.width : rect.width;
		const vbH = vb ? vb.height : rect.height;

		const contoursPx = svgElementToContours(svg, { flatnessPx: 1.0 });
		if (!contoursPx.length) return null;

		// Convert contours from SVG space to page px space
		const sx = rect.width / vbW;
		const sy = rect.height / vbH;
		const contoursPage = contoursPx.map((ring) =>
			ring.map((p) => ({ x: rect.left + p.x * sx, y: rect.top + p.y * sy }))
		);

		const shapes = classifyContoursIntoShapes(contoursPage);
		const mesh = shapesToMesh(shapes, {
			z0: 0,
			z1: embossHeight,
			pxPerMm,
			originPx: { x: signRect.left, y: signRect.top },
			flipY: true
		});
		if (mesh && mesh.vertices.length && mesh.triangles.length) meshEnsurePositiveVolume(mesh);
		return mesh;
	}

	function buildBaseMesh(signRect, { baseThickness, pxPerMm }) {
		const w = signRect.width / pxPerMm;
		const h = signRect.height / pxPerMm;
		const style = window.getComputedStyle(document.querySelector(".sign"));
		const radiusPx = parseCssPx(style.borderTopLeftRadius);
		const r = radiusPx / pxPerMm;
		// Expand outward by margin and shift so the sign content remains aligned
		// at (0,0) while the base extends beyond it.
		const marginMm = BASE_PLATE_MARGIN_MM;
		const outer = roundedRectContour(w + 2 * marginMm, h + 2 * marginMm, r + marginMm, 18)
			.map((p) => ({ x: p.x - marginMm, y: p.y - marginMm }));

		function circleRing(cx, cy, rad, segments = 36) {
			const pts = [];
			for (let i = 0; i < segments; i++) {
				const a = (i / segments) * Math.PI * 2;
				pts.push({ x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) });
			}
			return pts;
		}

		function normalizeCCW(ring) {
			const c = cleanRing(ring);
			return signedArea(c) < 0 ? c.slice().reverse() : c;
		}
		function normalizeCW(ring) {
			const c = cleanRing(ring);
			return signedArea(c) > 0 ? c.slice().reverse() : c;
		}

		function addCap(mesh, outer2d, holes2d, z, { flipY = true, invert = false } = {}) {
			let outerClean = normalizeCCW(outer2d);
			let holesClean = (holes2d || []).map((h) => normalizeCW(h)).filter((h) => h.length >= 3);
			const { vertices, indices } = earcutTriangulate(outerClean, holesClean);
			if (!indices || indices.length < 3) return { ok: false };

			const vertIdx = [];
			for (let i = 0; i < vertices.length; i += 2) {
				const x = vertices[i];
				const y = flipY ? -vertices[i + 1] : vertices[i + 1];
				vertIdx.push(meshAddVertex(mesh, { x, y, z }));
			}
			for (let i = 0; i < indices.length; i += 3) {
				const a = vertIdx[indices[i]];
				const b = vertIdx[indices[i + 1]];
				const c = vertIdx[indices[i + 2]];
				if (!invert) addTri(mesh, a, b, c);
				else addTri(mesh, c, b, a);
			}
			return { ok: true, outerLen: outerClean.length, holeLens: holesClean.map((h) => h.length), vertIdx };
		}

		function addWalls(mesh, botRingIdx, topRingIdx) {
			const n = Math.min(botRingIdx.length, topRingIdx.length);
			for (let i = 0; i < n; i++) {
				const a0 = botRingIdx[i];
				const b0 = botRingIdx[(i + 1) % n];
				const a1 = topRingIdx[i];
				const b1 = topRingIdx[(i + 1) % n];
				addTri(mesh, a0, b0, b1);
				addTri(mesh, a0, b1, a1);
			}
		}

		// Read mounting settings from the UI (panel-level settings).
		const screwEnabled = !!document.getElementById("screwHolesEnabled")?.checked;
		if (!screwEnabled) {
			const mesh = extrudePolygonToMesh(outer, [], { z0: 0, z1: baseThickness, flipY: true });
			if (mesh && mesh.vertices.length && mesh.triangles.length) meshEnsurePositiveVolume(mesh);
			return mesh;
		}

		// Fixed "normal small screw" sizing (clearance for a #8 / M4-ish screw).
		const holeDiaMm = 4.2;
		const holeR = holeDiaMm / 2;
		// Typical countersink is ~82deg included angle. Pick a larger top diameter so the sink is meaningful.
		const csDia = clamp(holeDiaMm * 2.2, holeDiaMm + 2.0, holeDiaMm + 10.0);
		const csR = csDia / 2;
		const halfAngleRad = (82 / 2) * (Math.PI / 180);
		let csDepth = (csR - holeR) / Math.tan(halfAngleRad);
		csDepth = clamp(csDepth, 0.4, baseThickness - 0.3);
		const zMid = baseThickness - csDepth;

		const wBase = w + 2 * marginMm;
		const hBase = h + 2 * marginMm;
		const minX = -marginMm;
		const minY = -marginMm;
		const maxX = minX + wBase;
		const maxY = minY + hBase;

		const pts = [];
		// Two-hole centered pattern:
		// - Wide signs: left-center + right-center
		// - Tall signs: top-center + bottom-center
		const borderPx = parseCssPx(style.borderTopWidth);
		const borderMmMesh = borderPx > 0 ? borderPx / pxPerMm : 0;
		// Hole center inset from sign outer edge: inner edge of white at borderMm, then 5 mm + countersink radius.
		const insetFromSignFaceMm = Math.max(
			borderMmMesh + COUNTERSINK_INSET_BEYOND_WHITE_MM + csR,
			r + csR + 0.25
		);
		const isWide = wBase >= hBase;

		// Avoid interference with raised/text: compute a conservative content bbox in mm
		// relative to the sign's top-left (same coord system as `w`,`h` before margin).
		let contentMm = null;
		try {
			const signEl = document.querySelector(".panel .sign");
			if (signEl) {
				// Only include actual visible content, NOT the full container (which often
				// spans the whole sign and would incorrectly block all placements).
				const els = Array.from(signEl.querySelectorAll(
					".streetName, .controlText, .shieldsContainer, .bannerShieldContainer, .guideArrows, .otherSymbols, .actionMessage"
				));
				for (const el of els) {
					if (!isVisibleEl(el)) continue;
					const b = el.getBoundingClientRect();
					if (!b.width || !b.height) continue;
					const left = (b.left - signRect.left) / pxPerMm;
					const right = (b.right - signRect.left) / pxPerMm;
					const top = (b.top - signRect.top) / pxPerMm;
					const bottom = (b.bottom - signRect.top) / pxPerMm;
					if (!contentMm) contentMm = { left, right, top, bottom };
					else {
						contentMm.left = Math.min(contentMm.left, left);
						contentMm.right = Math.max(contentMm.right, right);
						contentMm.top = Math.min(contentMm.top, top);
						contentMm.bottom = Math.max(contentMm.bottom, bottom);
					}
				}
			}
		} catch (e) {
			// ignore; content-aware placement is best-effort
		}

		const clearanceMm = holeR + 6.0; // keep away from raised/text by ~6mm beyond hole radius
		function yBlockedByContentMm(y) {
			if (!contentMm) return false;
			return (y >= (contentMm.top - clearanceMm)) && (y <= (contentMm.bottom + clearanceMm));
		}
		function xBlockedByContentMm(x) {
			if (!contentMm) return false;
			return (x >= (contentMm.left - clearanceMm)) && (x <= (contentMm.right + clearanceMm));
		}

		if (isWide) {
			// Wide sign rule: ALWAYS vertically centered. If that intersects content,
			// only push further outward horizontally (smaller inset), never change y.
			let insetX = insetFromSignFaceMm + marginMm;
			insetX = clamp(insetX, marginMm + csR + 1.0, wBase / 2 - (csR + 2.0));
			const y = minY + (hBase / 2);
			let leftX = minX + insetX;
			let rightX = maxX - insetX;
			const leftXWhiteSafe = leftX;
			const rightXWhiteSafe = rightX;
			if (yBlockedByContentMm(hBase / 2)) {
				// Try to place holes outside the content's horizontal span.
				if (contentMm) {
					leftX = Math.min(leftX, minX + (contentMm.left - clearanceMm));
					rightX = Math.max(rightX, minX + (contentMm.right + clearanceMm));
				}
				// Never move holes toward the perimeter past white+countersink clearance (Math.min on leftX was dragging into the ring).
				leftX = Math.max(leftXWhiteSafe, leftX);
				rightX = Math.min(rightXWhiteSafe, rightX);
				// Clamp to remain within the base.
				leftX = clamp(leftX, minX + (csR + 1.0), maxX - (csR + 1.0));
				rightX = clamp(rightX, minX + (csR + 1.0), maxX - (csR + 1.0));
			}
			pts.push([leftX, y], [rightX, y]);
		} else {
			// Tall sign rule: ALWAYS horizontally centered. If that intersects content,
			// only push outward vertically (toward top/bottom), never change x.
			let insetY = insetFromSignFaceMm + marginMm;
			insetY = clamp(insetY, marginMm + csR + 1.0, hBase / 2 - (csR + 2.0));
			const x = minX + (wBase / 2);
			let topY = minY + insetY;
			let botY = maxY - insetY;
			const topYWhiteSafe = topY;
			const botYWhiteSafe = botY;
			if (xBlockedByContentMm(wBase / 2)) {
				if (contentMm) {
					topY = Math.min(topY, minY + (contentMm.top - clearanceMm));
					botY = Math.max(botY, minY + (contentMm.bottom + clearanceMm));
				}
				topY = Math.max(topYWhiteSafe, topY);
				botY = Math.min(botYWhiteSafe, botY);
				topY = clamp(topY, minY + (csR + 1.0), maxY - (csR + 1.0));
				botY = clamp(botY, minY + (csR + 1.0), maxY - (csR + 1.0));
			}
			pts.push([x, topY], [x, botY]);
		}

		const holeSmallRings2d = pts.map(([x, y]) => circleRing(x, y, holeR, 40));
		const holeLargeRings2d = pts.map(([x, y]) => circleRing(x, y, csR, 40));

		const mesh = meshNew();

		// Bottom cap at z=0 uses the small (through) hole.
		const capBottom = addCap(mesh, outer, holeSmallRings2d, 0, { flipY: true, invert: true });
		// Top cap at z=baseThickness uses the larger countersink opening.
		const capTop = addCap(mesh, outer, holeLargeRings2d, baseThickness, { flipY: true, invert: false });
		if (!capBottom.ok || !capTop.ok) return null;

		// Build ring index arrays for walls.
		// capBottom.vertIdx ordering: outer then each hole (small)
		const outerBottomIdx = capBottom.vertIdx.slice(0, capBottom.outerLen);
		let cursorB = capBottom.outerLen;
		const holesBottomIdx = [];
		for (const len of capBottom.holeLens) {
			holesBottomIdx.push(capBottom.vertIdx.slice(cursorB, cursorB + len));
			cursorB += len;
		}

		const outerTopIdx = capTop.vertIdx.slice(0, capTop.outerLen);
		let cursorT = capTop.outerLen;
		const holesTopIdx = [];
		for (const len of capTop.holeLens) {
			holesTopIdx.push(capTop.vertIdx.slice(cursorT, cursorT + len));
			cursorT += len;
		}

		// Outer walls: straight from bottom to top.
		addWalls(mesh, outerBottomIdx, outerTopIdx);

		// Hole walls: cylinder (bottom -> mid) then frustum (mid -> top).
		for (let i = 0; i < holesBottomIdx.length; i++) {
			const ringB = holesBottomIdx[i];
			const ringT = holesTopIdx[i];
			const n = Math.min(ringB.length, ringT.length);

			// Mid ring at zMid, same XY as bottom small ring.
			const ringM = [];
			for (let k = 0; k < n; k++) {
				const vB = mesh.vertices[ringB[k]];
				ringM.push(meshAddVertex(mesh, { x: vB.x, y: vB.y, z: zMid }));
			}

			// Cylinder segment (bottom -> mid).
			addWalls(mesh, ringB, ringM);
			// Countersink frustum (mid -> top).
			addWalls(mesh, ringM, ringT);
		}

		if (mesh && mesh.vertices.length && mesh.triangles.length) meshEnsurePositiveVolume(mesh);
		return mesh;
	}

	function meshTo3mfObjectXml(mesh, id, name) {
		let verticesXml = "";
		for (const v of mesh.vertices) {
			verticesXml += `<vertex x="${v.x.toFixed(6)}" y="${v.y.toFixed(6)}" z="${v.z.toFixed(6)}" />`;
		}
		let trianglesXml = "";
		for (const t of mesh.triangles) {
			trianglesXml += `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}" />`;
		}
		const nameAttr = name ? ` name="${String(name).replace(/\"/g, "&quot;")}"` : "";
		return `<object id="${id}" type="model"${nameAttr}><mesh><vertices>${verticesXml}</vertices><triangles>${trianglesXml}</triangles></mesh></object>`;
	}

	function stripExportTag(key) {
		// exportTag() suffix: _YYYYMMDD_HHMMSS
		return String(key || "").replace(/_\d{8}_\d{6}$/, "");
	}

	function friendlyRaisedKeyName(colorKey) {
		const k = stripExportTag(colorKey);
		if (k === "text") return "text";
		if (/^[0-9a-f]{6}$/i.test(k)) return `color_${k.toLowerCase()}`;
		if (k === "unknown") return "color_unknown";
		return k.replace(/[^a-z0-9_]+/gi, "_");
	}

	function build3mfModelXml({ base, raisedByColor, baseThickness }) {
		// ids: 1 base, 2..N raised parts. In <build>, we emit one item per object so
		// slicers (Bambu Studio) show each part by its own name. We use build-item
		// transforms for Z offsets to avoid coplanar faces.
		let nextId = 1;
		const objXml = [];
		const buildItems = [];

		objXml.push(meshTo3mfObjectXml(base.mesh, nextId, base.name));
		buildItems.push({ id: nextId, dz: 0 });
		nextId++;

		for (const [colorKey, meshes] of raisedByColor.entries()) {
			const groupName = friendlyRaisedKeyName(colorKey);
			for (let i = 0; i < meshes.length; i++) {
				const mesh = meshes[i];
				if (!mesh || !mesh.vertices.length || !mesh.triangles.length) continue;
				const suffix = meshes.length > 1 ? `_${i + 1}` : "";
				objXml.push(meshTo3mfObjectXml(mesh, nextId, `raised_${groupName}${suffix}`));
				buildItems.push({ id: nextId, dz: baseThickness + RAISED_Z_GAP_MM });
				nextId++;
			}
		}

		const buildXml = buildItems
			.map(({ id, dz }) => {
				if (!dz) return `<item objectid="${id}" />`;
				return `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 0 0 ${Number(dz).toFixed(6)}" />`;
			})
			.join("");

		return `<?xml version="1.0" encoding="UTF-8"?>` +
			`<model xmlns="${NS_3MF}" unit="millimeter" xml:lang="en-US">` +
			`<resources>${objXml.join("")}</resources>` +
			`<build>${buildXml}</build>` +
			`</model>`;
	}

	function contentTypesXml() {
		return `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n` +
			`  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n` +
			`  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n` +
			`  <Default Extension="png" ContentType="image/png"/>\n` +
			`  <Default Extension="jpg" ContentType="image/jpeg"/>\n` +
			`</Types>\n`;
	}

	function relsXml() {
		return `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n` +
			`  <Relationship Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/3dmodel.model"/>\n` +
			`</Relationships>\n`;
	}

	async function download3mf(payload, filename = "3dsigncreator-export.3mf") {
		const zip = new JSZip();
		zip.file("[Content_Types].xml", contentTypesXml());
		zip.folder("_rels").file(".rels", relsXml());
		zip.folder("3D").file("3dmodel.model", build3mfModelXml(payload));
		const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		setTimeout(() => {
			URL.revokeObjectURL(a.href);
			a.remove();
		}, 1000);
	}

	function exportTag() {
		// Human-readable, filename-safe tag (local time).
		const d = new Date();
		const pad = (n) => String(n).padStart(2, "0");
		return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
	}

	function isVisibleEl(el) {
		const style = window.getComputedStyle(el);
		if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
		const r = el.getBoundingClientRect();
		return r.width > 1 && r.height > 1;
	}

	function rgbToHexKey(rgb) {
		const m = String(rgb || "").match(/rgba?\s*\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)/i);
		if (!m) return "unknown";
		const r = clamp(Math.round(Number(m[1])), 0, 255);
		const g = clamp(Math.round(Number(m[2])), 0, 255);
		const b = clamp(Math.round(Number(m[3])), 0, 255);
		const toHex = (n) => n.toString(16).padStart(2, "0");
		return `${toHex(r)}${toHex(g)}${toHex(b)}`;
	}

	const EXPORT_COMBINE_RAISED_TEXT = true;

	function meshMerged(meshes) {
		const out = meshNew();
		for (const m of meshes || []) {
			if (!m || !m.vertices || !m.vertices.length || !m.triangles || !m.triangles.length) continue;
			meshMerge(out, m);
		}
		return out.vertices.length && out.triangles.length ? out : null;
	}

	/**
	 * Build the complete 3MF mesh set for a city_distances sign directly from the
	 * SVG layout object (computed by main.js computeCityDistancesLayout).
	 * Works entirely in mm-space (pxPerMm = 1) — no DOM queries needed.
	 *
	 * Layers (Z = 0 is the print bed surface):
	 *   base plate  : z 0 → baseThickness          (sign background color)
	 *   border ring : z 0 → embossHeight            (white, raised)
	 *   text glyphs : z 0 → embossHeight            (white, raised)
	 */
	async function buildSignMeshesFromLayout(layout, { baseThickness = 3.0, embossHeight = 0.8 } = {}) {
		const { wMm, hMm, radiusMm, borderMm, drawFontMm, cityX, milesRightX, rowBaselines, color } = layout;
		const marginMm = BASE_PLATE_MARGIN_MM;

		// ── Base plate ────────────────────────────────────────────────────────────
		const outerBase = roundedRectContour(wMm + 2 * marginMm, hMm + 2 * marginMm, Math.max(0, radiusMm + marginMm), 18)
			.map((p) => ({ x: p.x - marginMm, y: p.y - marginMm }));
		const baseMesh = extrudePolygonToMesh(outerBase, [], { z0: 0, z1: baseThickness, flipY: true });
		if (baseMesh && baseMesh.vertices.length) meshEnsurePositiveVolume(baseMesh);

		// ── Border ring ───────────────────────────────────────────────────────────
		const outerBorder = roundedRectContour(wMm, hMm, radiusMm, 18);
		const innerR      = Math.max(0, radiusMm - borderMm);
		const innerBorder = roundedRectContour(
			Math.max(0.1, wMm - 2 * borderMm),
			Math.max(0.1, hMm - 2 * borderMm),
			innerR, 18
		).map((p) => ({ x: p.x + borderMm, y: p.y + borderMm }));
		const borderMesh = extrudePolygonToMesh(outerBorder, [innerBorder], { z0: 0, z1: embossHeight, flipY: true });
		if (borderMesh && borderMesh.vertices.length) meshEnsurePositiveVolume(borderMesh);

		// ── Text glyphs ───────────────────────────────────────────────────────────
		// Work entirely in mm-space: treat 1 mm as 1 "px" (pxPerMm = 1).
		const fontUrl = fontFileForFamily("series em");
		const font    = await loadFont(fontUrl);
		const textMesh = meshNew();

		const glyphOpts = { z0: 0, z1: embossHeight, pxPerMm: 1, originPx: { x: 0, y: 0 }, flipY: true };

		for (const row of rowBaselines) {
			// City label — left-aligned at cityX
			{
				const glyphs = font.stringToGlyphs(row.label);
				let penX = cityX;
				let prev = null;
				for (const g of glyphs) {
					if (!g) continue;
					if (prev) penX += font.getKerningValue(prev, g) * (drawFontMm / font.unitsPerEm);
					const gm = glyphToMesh(font, g, penX, row.y, drawFontMm, glyphOpts);
					if (gm) meshMerge(textMesh, gm);
					penX += (g.advanceWidth || 0) * (drawFontMm / font.unitsPerEm);
					prev = g;
				}
			}
			// Miles — right-aligned at milesRightX
			{
				const milesWidth = font.getAdvanceWidth(row.miles, drawFontMm);
				const glyphs     = font.stringToGlyphs(row.miles);
				let penX = milesRightX - milesWidth;
				let prev = null;
				for (const g of glyphs) {
					if (!g) continue;
					if (prev) penX += font.getKerningValue(prev, g) * (drawFontMm / font.unitsPerEm);
					const gm = glyphToMesh(font, g, penX, row.y, drawFontMm, glyphOpts);
					if (gm) meshMerge(textMesh, gm);
					penX += (g.advanceWidth || 0) * (drawFontMm / font.unitsPerEm);
					prev = g;
				}
			}
		}
		if (textMesh.vertices.length) meshEnsurePositiveVolume(textMesh);

		// ── Color buckets ─────────────────────────────────────────────────────────
		const paletteRgb = (typeof lib !== "undefined" && lib.colors && color && lib.colors[color])
			? lib.colors[color] : "#234F1E";
		const baseKey = rgbToHexKey(paletteRgb);

		const raisedByColor = new Map();
		const whiteMeshes = [borderMesh, textMesh].filter((m) => m && m.vertices.length);
		if (whiteMeshes.length) {
			const merged = meshMerged(whiteMeshes);
			if (merged) {
				meshEnsurePositiveVolume(merged);
				raisedByColor.set("ffffff", [merged]);
			}
		}

		return { base: { mesh: baseMesh, key: baseKey }, raisedByColor };
	}

	async function buildSignMeshes({ pxPerMm, baseThickness, embossHeight, combineRaisedText = EXPORT_COMBINE_RAISED_TEXT } = {}) {
		// Pure assembly: builds the same payload that the exporter writes to 3MF,
		// without any download/UI. Used by both export and self-test.
		const signEl = document.querySelector(".panel .sign");
		if (!signEl) throw new Error("Could not find sign element on the page.");
		const signRect = signEl.getBoundingClientRect();

		const panelColorName = (document.getElementById("panelColor") && document.getElementById("panelColor").value) || "";
		const paletteRgb = (typeof lib !== "undefined" && lib.colors && panelColorName && lib.colors[panelColorName]) ? lib.colors[panelColorName] : "";
		const baseKey = rgbToHexKey(paletteRgb || window.getComputedStyle(signEl).backgroundColor || "");

		const baseMesh = buildBaseMesh(signRect, { baseThickness, pxPerMm });

		const raisedByColor = new Map();
		const ensureList = (key) => {
			if (!raisedByColor.has(key)) raisedByColor.set(key, []);
			return raisedByColor.get(key);
		};

		// Borders
		const borderTargets = [
			document.querySelector(".panel .sign"),
			document.querySelector(".panel .exitTab"),
			document.querySelector(".panel .guideArrows")
		].filter((el) => el && isVisibleEl(el));
		for (const el of borderTargets) {
			const style = window.getComputedStyle(el);
			const key = rgbToHexKey(style.borderTopColor || style.color);
			const m = elementBorderToRaisedMesh(el, signRect, { embossHeight, baseThickness, pxPerMm });
			if (m) ensureList(key).push(m);
		}

		// Text
		const raisedTextMeshes = [];
		const fontCache = new Map();
		// IMPORTANT: `.controlText.distanceList` is structured DOM (rows/spans) and its
		// `textContent` collapses into a single long string, which breaks export layout.
		// Export its actual spans instead so the 3D matches the preview.
		const textTargets = Array.from(document.querySelectorAll(
			".panel .exitTab," +
			" .panel .controlText:not(.distanceList)," +
			" .panel .distanceCity, .panel .distanceMiles," +
			" .panel .banner, .panel .routeNumber, .panel .oSNum, .panel .actionMessage, .panel .exitOnlyText"
		));
		for (const el of textTargets) {
			const style = window.getComputedStyle(el);
			if (style.display === "none" || style.visibility === "hidden" || !el.textContent || !el.textContent.trim()) continue;
			const key = rgbToHexKey(style.color);
			const m = await elementTextToRaisedMesh(el, signRect, { embossHeight, baseThickness, pxPerMm }, fontCache);
			if (Array.isArray(m)) {
				for (const gm of m) {
					if (combineRaisedText) raisedTextMeshes.push(gm);
					else ensureList(key).push(gm);
				}
			} else if (m) {
				if (combineRaisedText) raisedTextMeshes.push(m);
				else ensureList(key).push(m);
			}
		}

		if (combineRaisedText && raisedTextMeshes.length) {
			const merged = meshMerged(raisedTextMeshes);
			if (merged) {
				meshEnsurePositiveVolume(merged);
				// A single raised object so slicers can recolor text in one click.
				ensureList("text").push(merged);
			}
		}

		// SVG graphics
		const objectTargets = Array.from(document.querySelectorAll(".panel object.shieldImg, .panel object.markerImg"))
			.filter((el) => isVisibleEl(el));
		for (const obj of objectTargets) {
			const key = "000000";
			const m = await objectTagToRaisedMesh(obj, signRect, { embossHeight, baseThickness, pxPerMm });
			if (m) ensureList(key).push(m);
		}

		return { base: { mesh: baseMesh, key: baseKey }, raisedByColor };
	}

	async function exportCurrentSignTo3mf({ layout } = {}) {
		const { baseThickness, embossHeight } = promptHeights();

		// City-distances signs: use the SVG layout directly — no DOM measurements.
		if (layout) {
			const { base, raisedByColor } = await buildSignMeshesFromLayout(layout, { baseThickness, embossHeight });
			const tag = exportTag();
			await download3mf(
				{ base: { mesh: base.mesh, name: `base_plate_${base.key}` }, raisedByColor, baseThickness },
				`3dsigncreator-export-${tag}.3mf`
			);
			return;
		}

		// All other sign types: DOM-based path (guide signs, etc.)
		const signEl = document.querySelector(".panel .sign");
		if (!signEl) throw new Error("Could not find sign element on the page.");
		const signRect = signEl.getBoundingClientRect();
		const pxPerMm = getPxPerMmFromPrompt(signRect);

		const { base, raisedByColor } = await buildSignMeshes({ pxPerMm, baseThickness, embossHeight, combineRaisedText: EXPORT_COMBINE_RAISED_TEXT });
		const tag = exportTag();

		await download3mf(
			{
				base: { mesh: base.mesh, name: `base_plate_${base.key}` },
				raisedByColor,
				baseThickness
			},
			`3dsigncreator-export-${tag}.3mf`
		);
	}

	// === Self-test: run the full pipeline in-browser and report mesh validity ===

	const SELF_TEST_GLYPH_STRING = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-./&";
	// US road sign families only. Mittelschrift / Old Parks are loaded by the
	// app for other regions but not validated here.
	const SELF_TEST_FONTS = [
		"fonts/roadgeek_2005_series_e-webfont.ttf",
		"fonts/roadgeek_2005_series_em-webfont.ttf",
		"fonts/roadgeek_2005_series_d-webfont.ttf",
		"fonts/roadgeek_2005_series_c-webfont.ttf"
	];

	async function selfTestGlyphs({ characters = SELF_TEST_GLYPH_STRING, fonts = SELF_TEST_FONTS, fontSizePx = 80, embossHeight = 0.8 } = {}) {
		const out = [];
		const opts = {
			z0: 0,
			z1: embossHeight,
			pxPerMm: 1,
			originPx: { x: 0, y: 0 },
			flipY: true
		};
		for (const fontUrl of fonts) {
			let font;
			try { font = await loadFont(fontUrl); }
			catch (e) {
				out.push({ font: fontUrl, char: null, ok: false, errors: [`load failed: ${e.message || e}`], stats: {} });
				continue;
			}
			for (const ch of characters) {
				const glyphs = font.stringToGlyphs(ch);
				if (!glyphs.length) continue;
				const g = glyphs[0];
				// Skip .notdef / unmapped: a font may legitimately not contain a character
				// (e.g. Mittelschrift only has digits). g.index === 0 means .notdef.
				if (!g || g.index === 0) continue;
				// A glyph with no path (advanceWidth-only, like space) is also not a failure.
				const path = g.getPath ? g.getPath(0, fontSizePx, fontSizePx) : null;
				const hasPath = path && path.commands && path.commands.some((c) => c.type !== "M" && c.type !== "Z");
				if (!hasPath) continue;
				const mesh = glyphToMesh(font, g, 0, fontSizePx, fontSizePx, opts);
				if (!mesh) {
					out.push({ font: fontUrl, char: ch, ok: false, errors: ["empty mesh from non-empty path"], stats: {} });
					continue;
				}
				const v = verifyMesh(mesh);
				out.push({ font: fontUrl, char: ch, ok: v.ok, errors: v.errors, stats: v.stats });
			}
		}
		return out;
	}

	async function selfTestExport({ pxPerMm = null, baseThickness = 3.0, embossHeight = 0.8 } = {}) {
		const signEl = document.querySelector(".panel .sign");
		if (!signEl) throw new Error("Sign element missing.");
		const signRect = signEl.getBoundingClientRect();
		const ppm = pxPerMm != null ? pxPerMm : Math.max(signRect.width, signRect.height) / 175;
		const { base, raisedByColor } = await buildSignMeshes({ pxPerMm: ppm, baseThickness, embossHeight, combineRaisedText: EXPORT_COMBINE_RAISED_TEXT });
		const out = [];
		out.push({ name: `base_${base.key}`, ...verifyMesh(base.mesh) });
		for (const [colorKey, meshes] of raisedByColor.entries()) {
			meshes.forEach((m, i) => {
				out.push({ name: `raised_${colorKey}_${i + 1}`, ...verifyMesh(m) });
			});
		}
		return out;
	}

	async function runSelfTest(opts = {}) {
		const t0 = performance.now();
		const glyphResults = await selfTestGlyphs(opts);
		const exportResults = await selfTestExport(opts);
		const ms = Math.round(performance.now() - t0);
		const summary = {
			elapsedMs: ms,
			glyph: {
				total: glyphResults.length,
				passed: glyphResults.filter((r) => r.ok).length,
				failed: glyphResults.filter((r) => !r.ok)
			},
			exportPart: {
				total: exportResults.length,
				passed: exportResults.filter((r) => r.ok).length,
				failed: exportResults.filter((r) => !r.ok)
			}
		};
		// eslint-disable-next-line no-console
		console.log("[export3mf self-test]", summary);
		return { summary, glyphResults, exportResults };
	}

	function showSelfTestResultsUI(result) {
		const { summary, glyphResults, exportResults } = result;
		const existing = document.getElementById("export3mfSelfTestModal");
		if (existing) existing.remove();

		const modal = document.createElement("div");
		modal.id = "export3mfSelfTestModal";
		Object.assign(modal.style, {
			position: "fixed", inset: "0",
			background: "rgba(0,0,0,0.5)",
			display: "flex", alignItems: "center", justifyContent: "center",
			zIndex: "9999", fontFamily: "sans-serif"
		});

		const card = document.createElement("div");
		Object.assign(card.style, {
			background: "white", color: "#222", padding: "16px 20px",
			borderRadius: "8px", maxWidth: "min(900px, 90vw)",
			maxHeight: "85vh", overflow: "auto", boxShadow: "0 8px 32px rgba(0,0,0,0.3)"
		});

		const h = document.createElement("h2");
		h.textContent = "3MF Export Self-Test";
		h.style.margin = "0 0 8px 0";
		card.appendChild(h);

		const sub = document.createElement("div");
		const allPass = summary.glyph.failed.length === 0 && summary.exportPart.failed.length === 0;
		sub.innerHTML = `<div style="margin-bottom:12px;color:${allPass ? "#0a7a2a" : "#a30000"};font-weight:600;">
			${allPass ? "All checks passed." : `${summary.glyph.failed.length + summary.exportPart.failed.length} issues found.`}
			<span style="color:#555;font-weight:400;"> (Glyphs ${summary.glyph.passed}/${summary.glyph.total}, Export parts ${summary.exportPart.passed}/${summary.exportPart.total}, ${summary.elapsedMs}ms)</span>
		</div>`;
		card.appendChild(sub);

		function table(title, rows, columns) {
			const wrap = document.createElement("div");
			wrap.style.marginBottom = "16px";
			const tt = document.createElement("h3");
			tt.textContent = title;
			tt.style.margin = "8px 0";
			wrap.appendChild(tt);
			const t = document.createElement("table");
			t.style.borderCollapse = "collapse";
			t.style.width = "100%";
			t.style.fontSize = "12px";
			const thead = document.createElement("thead");
			thead.innerHTML = `<tr>${columns.map((c) => `<th style="text-align:left;border-bottom:1px solid #ccc;padding:4px 6px;">${c.label}</th>`).join("")}</tr>`;
			t.appendChild(thead);
			const tb = document.createElement("tbody");
			for (const r of rows) {
				const tr = document.createElement("tr");
				if (!r.ok) tr.style.background = "#fff1f0";
				tr.innerHTML = columns.map((c) => `<td style="border-bottom:1px solid #eee;padding:4px 6px;vertical-align:top;">${c.get(r)}</td>`).join("");
				tb.appendChild(tr);
			}
			t.appendChild(tb);
			wrap.appendChild(t);
			return wrap;
		}

		const failedGlyphs = glyphResults.filter((r) => !r.ok);
		if (failedGlyphs.length > 0) {
			card.appendChild(table(`Failing glyphs (${failedGlyphs.length})`, failedGlyphs, [
				{ label: "Status", get: (r) => r.ok ? "✓" : "✗" },
				{ label: "Font", get: (r) => (r.font || "").split("/").pop() },
				{ label: "Char", get: (r) => r.char ? `<code>${r.char.replace(/[<>&]/g, (m) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[m]))}</code>` : "" },
				{ label: "Verts", get: (r) => r.stats && r.stats.verts || "" },
				{ label: "Tris", get: (r) => r.stats && r.stats.tris || "" },
				{ label: "Vol", get: (r) => r.stats && r.stats.volume != null ? r.stats.volume.toFixed(2) : "" },
				{ label: "Errors", get: (r) => (r.errors || []).join("; ") }
			]));
		} else {
			// When everything passes, show what's used by the current sign (fonts + chars),
			// plus the test configuration.
			const escapeHtml = (s) => String(s).replace(/[<>&]/g, (m) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[m]));

			const signFonts = new Set();
			const signChars = new Set();
			const signTextTargets = Array.from(document.querySelectorAll(
				".panel .exitTab," +
				" .panel .controlText:not(.distanceList)," +
				" .panel .distanceCity, .panel .distanceMiles," +
				" .panel .banner, .panel .routeNumber, .panel .oSNum, .panel .actionMessage, .panel .exitOnlyText"
			));
			for (const el of signTextTargets) {
				if (!el) continue;
				const style = window.getComputedStyle(el);
				if (style.display === "none" || style.visibility === "hidden") continue;
				const fam = (style.fontFamily || "").split(",")[0].trim().replace(/^"|"$/g, "");
				if (fam) signFonts.add(fam);
				const t = (el.textContent || "").replace(/\s+/g, "");
				for (const ch of t) signChars.add(ch);
			}
			const signFontsArr = Array.from(signFonts.values()).sort();
			const signCharsArr = Array.from(signChars.values()).sort();

			const fontsUsed = Array.from(new Set(glyphResults.map((r) => r.font).filter(Boolean)))
				.map((f) => String(f).split("/").pop());
			const cfg = document.createElement("div");
			cfg.style.margin = "0 0 12px 0";
			cfg.innerHTML =
				`<div style="margin-bottom:6px;"><b>Fonts used in sign:</b> ${signFontsArr.length ? signFontsArr.map((f) => `<code style="margin-right:6px;">${escapeHtml(f)}</code>`).join("") : "<i>(none detected)</i>"}</div>` +
				`<div style="margin-bottom:10px;"><b>Characters used in sign:</b> ${signCharsArr.length ? `<code>${escapeHtml(signCharsArr.join(""))}</code>` : "<i>(none detected)</i>"}</div>` +
				`<div style="margin-bottom:6px;"><b>Fonts tested:</b> ${fontsUsed.map((f) => `<code style="margin-right:6px;">${escapeHtml(f)}</code>`).join("")}</div>` +
				`<div><b>Characters tested:</b> <code>${escapeHtml(SELF_TEST_GLYPH_STRING)}</code></div>`;
			card.appendChild(cfg);

			const byFont = new Map();
			for (const r of glyphResults) {
				if (!r.font) continue;
				const k = String(r.font).split("/").pop();
				if (!byFont.has(k)) byFont.set(k, { font: k, total: 0, passed: 0 });
				const x = byFont.get(k);
				x.total++;
				if (r.ok) x.passed++;
			}
			card.appendChild(table(`Glyph results (${glyphResults.length})`, Array.from(byFont.values()), [
				{ label: "Status", get: () => "✓" },
				{ label: "Font", get: (r) => `<code>${r.font}</code>` },
				{ label: "Passed", get: (r) => `${r.passed}/${r.total}` },
				{ label: "Notes", get: () => "All glyph meshes manifold + positive volume" }
			]));
		}

		card.appendChild(table(`Export parts (${exportResults.length})`, exportResults, [
			{ label: "Status", get: (r) => r.ok ? "✓" : "✗" },
			{ label: "Name", get: (r) => r.name },
			{ label: "Verts", get: (r) => r.stats && r.stats.verts || "" },
			{ label: "Tris", get: (r) => r.stats && r.stats.tris || "" },
			{ label: "Comps", get: (r) => r.stats && r.stats.components || "" },
			{ label: "Vol", get: (r) => r.stats && r.stats.volume != null ? r.stats.volume.toFixed(2) : "" },
			{ label: "Errors", get: (r) => (r.errors || []).join("; ") }
		]));

		const close = document.createElement("button");
		close.textContent = "Close";
		Object.assign(close.style, { padding: "6px 12px", marginTop: "8px" });
		close.onclick = () => modal.remove();
		card.appendChild(close);

		modal.appendChild(card);
		modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });
		document.body.appendChild(modal);
	}

	async function runSelfTestUI() {
		try {
			const r = await runSelfTest();
			showSelfTestResultsUI(r);
		} catch (e) {
			alert(`Self-test failed: ${e && e.message ? e.message : e}`);
			// eslint-disable-next-line no-console
			console.error(e);
		}
	}

	return {
		exportCurrentSignTo3mf,
		runSelfTest,
		runSelfTestUI,
		// internals exposed for ad-hoc debugging from the console:
		_internals: {
			classifyContoursIntoShapes,
			interiorPointOfRing,
			extrudePolygonToMesh,
			verifyMesh,
			glyphToMesh,
			loadFont,
			commandsToContours
		}
	};
})();

