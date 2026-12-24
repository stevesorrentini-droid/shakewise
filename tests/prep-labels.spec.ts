import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// Prep labels under Batches: juices, syrups and batches with made, use by and initials, on Avery 5160.

test.describe('Prep labels', () => {
  test('the batch is suggested; print two items; initials are remembered', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('batch-cocktail').click();
    await expect(page.getByTestId('batch-editor')).toBeVisible();

    await page.getByTestId('prep-labels-toggle').click();
    await expect(page.locator('#prep-label-names option[value="Old Fashioned (example) batch"]')).toHaveCount(1);
    await page.getByTestId('label-made').fill('2026-12-24');
    await page.getByTestId('label-by').fill('SS');
    await page.getByTestId('label-name').first().fill('Old Fashioned (example) batch');
    await page.getByTestId('label-days').first().fill('7');
    await page.getByTestId('label-add').click();
    await page.getByTestId('label-name').nth(1).fill('Lime juice');
    await page.getByTestId('label-copies').nth(1).fill('3');
    await page.getByTestId('label-days').nth(1).fill('1');

    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('label-print').click()]);
    expect(file.suggestedFilename()).toBe('prep-labels-2026-12-24.pdf');
    const pdf = readFileSync(await file.path()).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('(Lime juice)');
    expect(pdf).toContain('(Use by Fri 12/25)');
    expect(pdf).toContain('(Use by Thu 12/31)');

    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('batch-cocktail').click();
    await page.getByTestId('prep-labels-toggle').click();
    await expect(page.getByTestId('label-by')).toHaveValue('SS');
  });
});
