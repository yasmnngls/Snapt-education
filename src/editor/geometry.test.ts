import { expect, it } from 'vitest';
import type { StrokeAnnotation } from '../types';
import { drawingBounds, strokeOutline } from './geometry';

it.each(['pen', 'highlight'] as const)('covers everything a %s stroke paints', (tool) => {
  const points = Array.from({ length: 20 }, (_, index) => ({ x: 100 + index * 20, y: 300 }));
  const stroke: StrokeAnnotation = { id: 's', type: 'stroke', tool, points, color: '#e6b325', width: 28.8 };
  const bounds = drawingBounds(stroke)!;
  const ys = strokeOutline(points, stroke.width, tool === 'highlight').filter((_, index) => index % 2 === 1);
  expect(Math.min(...ys)).toBeGreaterThanOrEqual(bounds.y);
  expect(Math.max(...ys)).toBeLessThanOrEqual(bounds.y + bounds.h);
});
