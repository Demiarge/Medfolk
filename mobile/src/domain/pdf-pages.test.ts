import { anchoredPosition, clamp, pageAt, stackPages } from './pdf-pages';

const A4 = { width: 595, height: 842 };
const view = { width: 400, height: 700 };

describe('stackPages', () => {
  it('stacks pages with a gap around each, keeping their shapes', () => {
    const { boxes, total } = stackPages([A4, { width: 100, height: 50 }], 400, 10);
    const first = (400 * 842) / 595;
    expect(boxes[0]).toEqual({ top: 10, height: first });
    expect(boxes[1]).toEqual({ top: 20 + first, height: 200 });
    expect(total).toBeCloseTo(first + 230);
  });
});

describe('pageAt', () => {
  const { boxes, total } = stackPages([A4, A4, A4], 400, 10);

  it('follows the middle of the screen', () => {
    expect(pageAt(boxes, 0, 700, total)).toBe(0);
    expect(pageAt(boxes, 200, 700, total)).toBe(0);
    expect(pageAt(boxes, 260, 700, total)).toBe(1);
  });

  it('is the first page at the top and the last at the end', () => {
    expect(pageAt(boxes, 0, 1600, total)).toBe(0);
    expect(pageAt(boxes, total - 700, 700, total)).toBe(2);
    expect(pageAt([], 5, 700, 0)).toBe(0);
  });
});

describe('anchoredPosition', () => {
  it('keeps the point under the finger', () => {
    const at = anchoredPosition({ x: 200, y: 900 }, { x: 200, y: 350 }, 2, view, 3000);
    expect(at).toEqual({ x: -200, y: 725 });
    expect(at.x + 200 * 2).toBe(200);
    expect((900 - at.y) * 2).toBe(350);
  });

  it('never shows space outside the document', () => {
    expect(anchoredPosition({ x: 0, y: 0 }, { x: 300, y: 500 }, 2, view, 3000)).toEqual({
      x: 0,
      y: 0,
    });
    expect(anchoredPosition({ x: 400, y: 3000 }, { x: 0, y: 0 }, 2, view, 3000)).toEqual({
      x: -400,
      y: 2650,
    });
  });

  it('stays at the top when the document is shorter than the screen', () => {
    expect(anchoredPosition({ x: 200, y: 300 }, { x: 200, y: 300 }, 1, view, 600).y).toBe(0);
    expect(clamp(5, 0, -100)).toBe(0);
  });
});
