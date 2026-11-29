"""Minimal reader for zipped ESRI shapefiles of polylines (Natural Earth roads / railroads), standard library only.

    for props, parts in read_zip(path, "ne_10m_roads", bbox=(-19, 27, 5, 44.5)):
        ...  # props: dict of the .dbf fields; parts: list of [(lon, lat), ...]

Reads the .shp (shape types 3 PolyLine and 13 PolyLineZ) and the .dbf (dBASE III) as data; nothing is executed.
"""
import struct
import zipfile


def _dbf(raw, encoding="utf-8"):
    n, hlen, rlen = struct.unpack("<xxxxIHH", raw[:12])
    fields = []
    pos = 32
    while raw[pos] != 0x0D:
        name = raw[pos:pos + 11].split(b"\0")[0].decode("ascii")
        ftype, flen = chr(raw[pos + 11]), raw[pos + 16]
        fields.append((name, ftype, flen))
        pos += 32
    out = []
    for i in range(n):
        rec = raw[hlen + i * rlen: hlen + (i + 1) * rlen]
        o, d = 1, {}
        for name, ftype, flen in fields:
            v = rec[o:o + flen].decode(encoding, "replace").strip()
            o += flen
            if ftype in "NF":
                try:
                    v = float(v) if v else None
                except ValueError:
                    v = None
            d[name] = v
        out.append(d)
    return out


def _shp(raw, bbox=None):
    pos, end = 100, len(raw)
    while pos + 8 <= end:
        _, clen = struct.unpack(">ii", raw[pos:pos + 8])
        body = raw[pos + 8: pos + 8 + clen * 2]
        pos += 8 + clen * 2
        st = struct.unpack("<i", body[:4])[0]
        if st not in (3, 13):
            yield None
            continue
        xmin, ymin, xmax, ymax = struct.unpack("<4d", body[4:36])
        if bbox and (xmax < bbox[0] or xmin > bbox[2] or ymax < bbox[1] or ymin > bbox[3]):
            yield None
            continue
        npart, npt = struct.unpack("<ii", body[36:44])
        parts = list(struct.unpack(f"<{npart}i", body[44:44 + 4 * npart])) + [npt]
        o = 44 + 4 * npart
        xy = struct.unpack(f"<{2 * npt}d", body[o:o + 16 * npt])
        yield [[(xy[2 * k], xy[2 * k + 1]) for k in range(parts[j], parts[j + 1])] for j in range(npart)]


def read_zip(path, stem, bbox=None, encoding="utf-8"):
    """yield (props, parts) for every polyline whose bounding box meets bbox (lon0, lat0, lon1, lat1)"""
    with zipfile.ZipFile(path) as z:
        recs = _dbf(z.read(stem + ".dbf"), encoding)
        for props, parts in zip(recs, _shp(z.read(stem + ".shp"), bbox)):
            if parts:
                yield props, parts
