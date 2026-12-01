import random
from PIL import Image, ImageFilter, ImageEnhance, ImageDraw
random.seed(7)
page = Image.open('page-1.jpg').convert('RGB')   # 1275x1650 at 150 dpi
W, H = 1500, 2000

def coeffs(src, dst):
    import numpy as np
    A = []; B = []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u*x, -u*y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v*x, -v*y]); B.append(v)
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()

def photo(tilt=True):
    bg = Image.new('RGB', (W, H), (92, 70, 52))           # a bar top
    d = ImageDraw.Draw(bg)
    for i in range(0, H, 7):
        d.line([(0, i), (W, i + random.randint(-3, 3))], fill=(92 + random.randint(-10, 8), 70 + random.randint(-8, 6), 52 + random.randint(-6, 6)))
    w, h = page.size
    dst = [(150, 120), (1360, 170), (1400, 1880), (110, 1840)] if tilt else [(110, 170), (1390, 170), (1390, 1830), (110, 1830)]
    warped = page.transform((W, H), Image.PERSPECTIVE, coeffs([(0, 0), (w, 0), (w, h), (0, h)], dst), Image.BICUBIC)
    mask = Image.new('L', (W, H), 0); ImageDraw.Draw(mask).polygon(dst, fill=255)
    bg.paste(warped, (0, 0), mask)
    # uneven light: darker toward the bottom right
    shade = Image.linear_gradient('L').resize((W, H)).rotate(35, expand=False)
    bg = Image.composite(bg, ImageEnhance.Brightness(bg).enhance(0.72), shade.point(lambda p: 255 - p // 2))
    return bg

photo().save('shakewise-test-invoice-photo.jpg', quality=82)
photo().rotate(90, expand=True).save('shakewise-test-invoice-sideways.jpg', quality=82)
photo().rotate(180).save('shakewise-test-invoice-upside-down.jpg', quality=82)
photo().filter(ImageFilter.GaussianBlur(3.2)).save('shakewise-test-invoice-blurry.jpg', quality=82)
dim = ImageEnhance.Contrast(ImageEnhance.Brightness(photo()).enhance(0.38)).enhance(0.6)
dim.save('shakewise-test-invoice-dim.jpg', quality=82)
