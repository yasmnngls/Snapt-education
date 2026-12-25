import { describe, expect, it } from 'vitest';
import type { DetectedBlock, Rect } from '../types';
import { keepBlockIds, suggestNotes } from './suggest';

function line(id: string, y: number, text = 'Mitosis: division of the cell nucleus'): DetectedBlock {
  return { id, text, x: 100, y, w: 500, h: 40, confidence: 90 };
}

describe('keepBlockIds', () => {
  it('keeps the id of a line found in the same place, even if it reads differently', () => {
    const [block] = keepBlockIds([line('old', 100)], [line('new', 103, 'Mitosis: division of the cell nucieus')]);
    expect(block).toMatchObject({ id: 'old', y: 103, text: 'Mitosis: division of the cell nucieus' });
  });

  it('matches by position when an earlier line appears or disappears', () => {
    const next = keepBlockIds([line('a', 100), line('b', 200)], [line('n0', 20), line('n1', 201)]);
    expect(next.map((block) => block.id)).toEqual(['n0', 'b']);
  });

  it('never gives two lines the same id', () => {
    const split = [line('n0', 100), line('n1', 105)];
    const ids = keepBlockIds([line('old', 100)], split).map((block) => block.id);
    expect(ids).toEqual(['old', 'n1']);
  });

  it('does not let a new line take over the id of a different old line', () => {
    const [block] = keepBlockIds([line('a', 100)], [line('a', 700)]);
    expect(block.id).not.toBe('a');
  });

  it('leaves a first reading unchanged', () => {
    const blocks = [line('a', 100)];
    expect(keepBlockIds([], blocks)).toEqual(blocks);
  });
});

describe('suggestNotes', () => {
  const slide = { slideWidth: 1600, slideHeight: 900, placedBlockIds: [], dismissedBlockIds: [] };

  it('suggests the term from a definition', () => {
    const [note] = suggestNotes({ ...slide, blocks: [line('a', 100)] });
    expect(note).toMatchObject({ text: 'Remember Mitosis', blockId: 'a' });
  });

  const box = { w: 512, h: 73.6 * 2.6 };
  const covers = (note: { x: number; y: number }, rect: Rect) =>
    note.x < rect.x + rect.w && note.x + box.w > rect.x && note.y < rect.y + rect.h && note.y + box.h > rect.y;

  it('places notes clear of drawings', () => {
    const drawing = { x: 620, y: 60, w: 600, h: 200 };
    const [note] = suggestNotes({ ...slide, blocks: [line('a', 100)], avoid: [drawing] });
    expect(covers(note, drawing)).toBe(false);
  });

  it('picks the least covered spot when every spot is taken', () => {
    const top = { x: 0, y: 0, w: 1600, h: 640 };
    const bottom = { x: 0, y: 640, w: 1600, h: 40 };
    const [note] = suggestNotes({ ...slide, blocks: [line('a', 100)], avoid: [top, bottom] });
    expect(covers(note, top)).toBe(false);
  });

  it('does not bring back a dismissed line', () => {
    expect(suggestNotes({ ...slide, blocks: [line('a', 100)], dismissedBlockIds: ['a'] })).toEqual([]);
  });
});
