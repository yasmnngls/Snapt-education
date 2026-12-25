import { expect, test } from '@playwright/test';
import { seedSlide } from './seed';

for (const [what, url, name] of [
  ['class', '/classes/c1', 'Biology 101'],
  ['lecture', '/lectures/l1', 'Cell division'],
] as const) {
  test(`a ${what} can be renamed`, async ({ page }) => {
    await seedSlide(page);
    await page.goto(url);
    const heading = page.getByRole('heading', { level: 1 });
    const rename = page.getByRole('button', { name: `Rename ${what}` });
    const field = page.getByRole('textbox', { name: `New ${what} name` });
    await expect(heading).toHaveText(name);

    await rename.click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(name);
    await field.fill('Something else');
    await page.getByRole('button', { name: 'Save' }).press('Escape');
    await expect(heading).toHaveText(name);
    await expect(rename).toBeFocused();

    await rename.click();
    await field.fill('   ');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert')).toContainText('name first');
    await expect(field).toBeFocused();

    await field.fill('  New name  ');
    await field.press('Enter');
    await expect(heading).toHaveText('New name');
    await expect(rename).toBeFocused();
    await expect(page.getByLabel('Location')).toContainText('New name');
    await page.reload();
    await expect(heading).toHaveText('New name');
  });
}
