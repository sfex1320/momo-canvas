"""独立标准库 XML 解析：不用产品的 SVG 解析器或正则断言分组。"""
import sys, json, re
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
baseline = '--baseline' in sys.argv
ids = set()
counts = {}
topology = {'maxSubpaths': 0, 'crossElementCompoundPaths': 0}
def polygon(d):
    tokens = re.findall(r'[A-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?', d)
    i, points, current = 0, [], (0, 0)
    while i < len(tokens):
        command = tokens[i]
        i += 1
        if command == 'Z':
            continue
        size = {'M': 2, 'L': 2, 'C': 6}[command]
        values = list(map(float, tokens[i:i+size]))
        i += size
        end = tuple(values[-2:])
        if command == 'C':
            a, b, c = current, values[:2], values[2:4]
            for step in range(1, 65):
                t = step / 64
                points.append(tuple((1-t)**3*a[k]+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*end[k] for k in (0, 1)))
        else:
            points.append(end)
        current = end
    return points

def inside(p, loop):
    value = False
    for a, b in zip(loop, loop[1:]+loop[:1]):
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]:
            value = not value
    return value

for node in root.iter():
    tag = node.tag.split('}')[-1]
    counts[tag] = counts.get(tag, 0) + 1
    if tag == 'path':
        loops = [polygon(d) for d in re.findall(r'M[^M]*', node.get('d', ''))]
        areas = [abs(sum(a[0]*b[1]-a[1]*b[0] for a, b in zip(p, p[1:]+p[:1]))) for p in loops]
        roots = sum(not any(areas[j] > areas[i] and inside(p[0], q) for j, q in enumerate(loops) if i != j) for i, p in enumerate(loops))
        topology['maxSubpaths'] = max(topology['maxSubpaths'], len(loops))
        if roots > 1:
            topology['crossElementCompoundPaths'] += 1
    if baseline:
        continue
    assert tag not in ('mask', 'clipPath', 'use', 'image'), tag
    assert 'transform' not in node.attrib, '坐标必须展开为绝对值'
    if tag not in ('g', 'path'):
        continue
    name = node.get('id', '')
    assert name and name not in ids, '对象/组必须有唯一名称: ' + name
    ids.add(name)
    assert re.match(r'[A-Za-z_\u0080-\uffff]', name), 'XML 名称起始字符'
    assert any('\u4e00' <= c <= '\u9fff' for c in name), '必须有可读中文语义名: ' + name
    if tag == 'g':
        assert len(node), '不导出空编组'
        assert node.get('data-part') or node.get('data-layer'), '部件/填色/线条层语义'
    if tag == 'path':
        assert node.get('data-element'), '每个连通元素保留名称'
        assert not re.search(r'[mlhvcsqta]', re.sub(r'[eE][-+]?\d+', '', node.get('d', ''))), '只能用绝对命令'
        loops = [polygon(d) for d in re.findall(r'M[^M]*', node.get('d', ''))]
        if len(loops) > 1:
            assert all(inside(p[0], loops[0]) for p in loops[1:]), '复合路径跨越独立外环: ' + name
            for i, hole in enumerate(loops[1:]):
                assert not any(inside(hole[0], other) for j, other in enumerate(loops[1:]) if i != j), '孔内独立元素必须另建对象: ' + name
print(json.dumps({'counts': counts, 'topology': topology}, ensure_ascii=False))
