import { expect, it } from 'vitest';
import { assist } from './assist';

it('keeps the whole note when asked to make it clearer', () => {
  const draft = { text: 'mitosis is really just how one cell becomes two identical daughter cells', x: 0, y: 0 };
  const result = assist({ message: 'Make it clearer', draft, blocks: [], taken: [], slideWidth: 1600, slideHeight: 900 });
  expect(result.draft?.text).toBe('Mitosis is how one cell becomes two identical daughter cells');
});
