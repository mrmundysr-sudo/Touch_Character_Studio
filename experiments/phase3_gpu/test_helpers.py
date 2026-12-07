import numpy as np, os, sys, json, cv2
sys.path.insert(0, os.path.dirname(__file__)); import touch_exp as T
root = os.path.join(os.path.dirname(__file__), '../..'); tc = os.environ.get('TOUCH_CHESS', '/home/user/touch_chess')
p = cv2.cvtColor(cv2.imread(os.path.join(root, 'examples/test_portraits/p1_baseline.jpg')), cv2.COLOR_BGR2RGB)
f, found = T.face_square(p); assert f.shape == (512, 512, 3) and found, 'face crop'
c = T.control_from_template(os.path.join(tc, 'assets/characters/matthew/surprised.webp')); assert c.size == (832, 1216) and np.asarray(c)[:400].max() == 0 and np.asarray(c).max() > 100, 'control'
fr = []
for e in T.EXPRESSIONS:
    im = T.load_rgba_on(os.path.join(tc, f'assets/characters/evelyn/{e}.webp')); a = np.dstack([im, np.full(im.shape[:2], 255, np.uint8)]); a[:20] = 0; fr.append(a)
F = T.fit_frames(fr); assert all(x.shape == (800, 480, 4) for x in F) and T.strip_from_frames(F).shape == (800, 2400, 4), 'frames'
assert T.contact_sheet([[f, f], [f]], ['a', 'b']).shape[0] > 0 and abs(T.cos([1, 0], [1, 0]) - 1) < 1e-6
print('helpers OK')
