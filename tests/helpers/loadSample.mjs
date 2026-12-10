// Exercise the teacher-visible entry point instead of reaching into app state.
export async function openGuide(page) {
  await page.getByRole('button', { name: 'Guide', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'ChilliMark', exact: true });
  await dialog.waitFor();
  return dialog;
}
export async function loadSample(page, variant) {
  const guide = await openGuide(page);
  const samples = guide.getByLabel('Load sample', { exact: true });
  await samples.scrollIntoViewIfNeeded();
  await samples.selectOption(variant);
  await guide.waitFor({ state: 'detached', timeout: 120000 });
}
