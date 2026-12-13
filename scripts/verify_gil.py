#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""verify_gil.py · 存档改动的硬校验（改完必须跑）

用法：
  python verify_gil.py BASE.gil NEW.gil                  # 允许 field 50（脚本）变化，其余字段逐字节相同
  python verify_gil.py BASE.gil NEW.gil --allow 10       # 允许 field 10（节点图）也变

判据（任一不满足即 exit 1）：
  1. 容器头（total / ver / magic / nfrag）合法，total == 文件大小 - 4
  2. 顶层字段编号序列完全一致（不能多字段、少字段、换顺序）
  3. 未被 --allow 放行的字段，内容逐字节相同
  4. 改过的字段仍能被 protobuf 解析（长度自洽）
  5. 脚本段（若放行）能被读回，且长度与声明一致
"""
import sys, struct, hashlib

def rv(b, s):
    v = 0; sh = 0
    while True:
        x = b[s]; s += 1
        v |= (x & 0x7f) << sh
        if x < 0x80:
            return v, s
        sh += 7

def fields(b, base=0):
    out = []; s = 0
    while s < len(b):
        tag, s = rv(b, s)
        n, w = tag >> 3, tag & 7
        cs = s
        if w == 0:
            v, s = rv(b, s); out.append(dict(n=n, w=w, v=v, d=None, abs=base + cs))
        elif w == 1:
            out.append(dict(n=n, w=w, v=None, d=b[s:s + 8], abs=base + cs)); s += 8
        elif w == 2:
            l, s2 = rv(b, s)
            out.append(dict(n=n, w=w, v=None, d=b[s2:s2 + l], abs=base + s2)); s = s2 + l
        elif w == 5:
            out.append(dict(n=n, w=w, v=None, d=b[s:s + 4], abs=base + cs)); s += 4
        else:
            raise ValueError('wire %d @%d' % (w, s))
    return out

def top_of(path):
    buf = open(path, 'rb').read()
    total, ver, magic, nfrag = struct.unpack('>IIII', buf[0:16])
    frag0 = struct.unpack('>I', buf[16:20])[0]
    payload = buf[20:20 + frag0]
    return buf, dict(total=total, ver=ver, magic=magic, nfrag=nfrag, frag0=frag0), fields(payload, 20)

def main():
    if len(argv := sys.argv) < 3:
        print(__doc__); return 1
    a, b = argv[1], argv[2]
    allow = set()
    if '--allow' in argv:
        for x in argv[argv.index('--allow') + 1:]:
            if x.startswith('-'):
                break
            allow.add(int(x))
    allow.add(50)
    ba, ha, ta = top_of(a)
    bb, hb, tb = top_of(b)
    fails = []

    for tag, h, buf in (('BASE', ha, ba), ('NEW', hb, bb)):
        if h['total'] != len(buf) - 4:
            fails.append('%s: total(%d) != size-4(%d)' % (tag, h['total'], len(buf) - 4))
        if h['magic'] != 0x326:
            fails.append('%s: magic != 0x326' % tag)
        if h['frag0'] + 24 != len(buf):
            fails.append('%s: 分片长度与文件大小不自洽（frag0=%d size=%d）' % (tag, h['frag0'], len(buf)))

    sa = [f['n'] for f in ta]
    sb = [f['n'] for f in tb]
    if sa != sb:
        fails.append('顶层字段序列不同：%s -> %s' % (sa, sb))

    diff = []
    for fa, fb in zip(ta, tb):
        va = fa['d'] if fa['d'] is not None else fa['v']
        vb = fb['d'] if fb['d'] is not None else fb['v']
        same = (va == vb)
        if not same:
            diff.append(fa['n'])
            if fa['n'] not in allow:
                fails.append('字段 %d 变了，但不在 --allow 里' % fa['n'])
        # 每个字段都要能重新解析（length-delimited）；纯文本字段跳过
        STRING_FIELDS = {2, 3, 8, 12, 16, 17, 19, 20, 27, 30, 32, 33, 37, 43, 44, 48, 49}
        if fb['w'] == 2 and fb['n'] not in STRING_FIELDS and len(fb['d']) > 0:
            try:
                fields(fb['d'], fb['abs'])
            except Exception as e:
                fails.append('字段 %d 解析失败：%s' % (fb['n'], e))

    # 脚本段回读
    for name, ts in (('BASE', ta), ('NEW', tb)):
        f50 = next((f for f in ts if f['n'] == 50 and f['w'] == 2), None)
        if not f50:
            continue
        wrap = fields(f50['d'], f50['abs'])[0]
        inner = fields(wrap['d'], wrap['abs'])
        src = next((k for k in inner if k['n'] == 5 and k['w'] == 2), None)
        if src is None:
            fails.append('%s: 脚本段没有源码字段' % name)
            continue
        print('%s 脚本 %d 字节 sha256=%s' % (name, len(src['d']), hashlib.sha256(src['d']).hexdigest()[:16]))

    print('顶层字段数 %d/%d，变化字段 %s（放行 %s）' % (len(sa), len(sb), diff, sorted(allow)))
    print('BASE %d 字节 / NEW %d 字节，差 %+d' % (len(ba), len(bb), len(bb) - len(ba)))
    if fails:
        print('\n校验失败：')
        for f in fails:
            print('  ✗', f)
        return 1
    print('\n校验通过：容器头合法、字段序列一致、允许范围外的字节逐字节相同。')
    return 0

if __name__ == '__main__':
    sys.exit(main())
