/**
 * @object FluxGeometry
 * @description Pure 2D geometry helpers for hit testing, intersection, stroke simplification, and angle snapping.
 */
const FluxGeometry = {
    getDistPointToSegment(p, v, w) {
        const l2 = Math.pow(v.x - w.x, 2) + Math.pow(v.y - w.y, 2);
        if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
        let t = Math.max(0, Math.min(1, ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2));
        return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
    },

    segmentsIntersect(a1, a2, b1, b2) {
        const ccw = (p1, p2, p3) => (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
        return (ccw(a1, b1, b2) !== ccw(a2, b1, b2)) && (ccw(a1, a2, b1) !== ccw(a1, a2, b2));
    },

    getDistSegmentToSegment(a1, a2, b1, b2) {
        if (a1.x === a2.x && a1.y === a2.y) {
            return FluxGeometry.getDistPointToSegment(a1, b1, b2);
        }
        if (b1.x === b2.x && b1.y === b2.y) {
            return FluxGeometry.getDistPointToSegment(b1, a1, a2);
        }
        if (FluxGeometry.segmentsIntersect(a1, a2, b1, b2)) return 0;
        return Math.min(
            FluxGeometry.getDistPointToSegment(a1, b1, b2),
            FluxGeometry.getDistPointToSegment(a2, b1, b2),
            FluxGeometry.getDistPointToSegment(b1, a1, a2),
            FluxGeometry.getDistPointToSegment(b2, a1, a2)
        );
    },

    simplifyPenPoints(points, tolerance = 0.35, maxSegmentDist = Infinity) {
        if (!points || points.length <= 2) return points;
        const len = points.length;
        const sqTolerance = tolerance * tolerance;
        const keep = new Uint8Array(len);
        keep[0] = 1;
        keep[len - 2] = 1;
        keep[len - 1] = 1;

        const stack = [[0, len - 1]];
        while (stack.length > 0) {
            const pair = stack.pop();
            const first = pair[0];
            const last = pair[1];
            if (last - first <= 1) continue;

            const a = points[first];
            const b = points[last];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const lenSq = dx * dx + dy * dy;

            let maxDistSq = 0;
            let index = -1;

            for (let i = first + 1; i < last; i++) {
                const p = points[i];
                let distSq;
                if (lenSq === 0) {
                    const px = p.x - a.x;
                    const py = p.y - a.y;
                    distSq = px * px + py * py;
                } else {
                    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
                    if (t <= 0) {
                        const px = p.x - a.x;
                        const py = p.y - a.y;
                        distSq = px * px + py * py;
                    } else if (t >= 1) {
                        const px = p.x - b.x;
                        const py = p.y - b.y;
                        distSq = px * px + py * py;
                    } else {
                        const projX = a.x + t * dx;
                        const projY = a.y + t * dy;
                        const px = p.x - projX;
                        const py = p.y - projY;
                        distSq = px * px + py * py;
                    }
                }
                if (distSq > maxDistSq) {
                    maxDistSq = distSq;
                    index = i;
                }
            }

            if (maxDistSq > sqTolerance && index !== -1) {
                keep[index] = 1;
                stack.push([first, index]);
                stack.push([index, last]);
            }
        }

        // Preserve intermediate points whenever gaps exceed maxSegmentDist so midpoint
        // quadratic Bezier smoothing never cuts corners or shortens stroke endings
        if (Number.isFinite(maxSegmentDist) && maxSegmentDist > 0) {
            const maxSq = maxSegmentDist * maxSegmentDist;
            let lastKeptIdx = 0;
            for (let i = 1; i < len - 1; i++) {
                if (keep[i]) {
                    lastKeptIdx = i;
                    continue;
                }
                const prev = points[lastKeptIdx];
                const curr = points[i];
                const dx = curr.x - prev.x;
                const dy = curr.y - prev.y;
                if (dx * dx + dy * dy >= maxSq) {
                    keep[i] = 1;
                    lastKeptIdx = i;
                }
            }
        }

        const result = [];
        for (let i = 0; i < len; i++) {
            if (keep[i]) result.push(points[i]);
        }
        return result;
    },

    snapPointTo45(anchor, target) {
        const dx = target.x - anchor.x;
        const dy = target.y - anchor.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.001) {
            return { x: target.x, y: target.y };
        }

        const angle = Math.atan2(dy, dx);
        const step = Math.PI / 4;
        const normMod = ((Math.round(angle / step) % 8) + 8) % 8;

        if (normMod === 0) {
            return { x: anchor.x + dist, y: anchor.y };
        } else if (normMod === 2) {
            return { x: anchor.x, y: anchor.y + dist };
        } else if (normMod === 4) {
            return { x: anchor.x - dist, y: anchor.y };
        } else if (normMod === 6) {
            return { x: anchor.x, y: anchor.y - dist };
        } else {
            const dDiag = dist / Math.SQRT2;
            const sx = (normMod === 1 || normMod === 7) ? 1 : -1;
            const sy = (normMod === 1 || normMod === 3) ? 1 : -1;
            return { x: anchor.x + sx * dDiag, y: anchor.y + sy * dDiag };
        }
    }
};

window.FluxGeometry = FluxGeometry;