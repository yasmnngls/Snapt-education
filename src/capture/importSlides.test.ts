import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { addSlide, db, moveSlide } from '../db';
import { byName } from './importSlides';

const image = () => ({ blob: new Blob(['x'], { type: 'image/png' }), width: 1600, height: 900 });
const order = async () => (await db.slides.where('lectureId').equals('l1').sortBy('order')).map((row) => row.id);

beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
  await db.lectures.add({ id: 'l1', classId: 'c1', title: 'Cells', createdAt: 1 });
});

it('orders files by name, counting numbers as numbers', () => {
  const files = ['Slide10.png', 'slide2.png', 'Slide1.png'].map((name) => new File([], name));
  expect(byName(files).map((file) => file.name)).toEqual(['Slide1.png', 'slide2.png', 'Slide10.png']);
});

it('adds slides at the end of the lecture', async () => {
  const ids = [await addSlide('l1', image()), await addSlide('l1', image()), await addSlide('l1', image())];
  expect(await order()).toEqual(ids);
});

it('does not add a slide to a deleted lecture', async () => {
  await db.lectures.delete('l1');
  await expect(addSlide('l1', image())).rejects.toThrow('no longer on this device');
  expect(await db.slides.count()).toBe(0);
});

it('moves a slide one place, and stays put at either end', async () => {
  const [a, b, c] = [await addSlide('l1', image()), await addSlide('l1', image()), await addSlide('l1', image())];
  await moveSlide(c, -1);
  expect(await order()).toEqual([a, c, b]);
  await moveSlide(a, 1);
  expect(await order()).toEqual([c, a, b]);
  await moveSlide(c, -1);
  await moveSlide(b, 1);
  expect(await order()).toEqual([c, a, b]);
});

it('moves slides that share the same order number', async () => {
  const [a, b] = [await addSlide('l1', image()), await addSlide('l1', image())];
  await db.slides.toCollection().modify({ order: 1 });
  const [first, second] = await order();
  expect([first, second].sort()).toEqual([a, b].sort());
  await moveSlide(second, -1);
  expect(await order()).toEqual([second, first]);
});
