// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { initDepartmentSelect } from '../../src/utils/departmentSelect';

beforeEach(() => { document.body.innerHTML = '<select id="department" required></select><input id="department-other" hidden disabled />'; });
describe('Department selection', () => {
  it('supports common selections without requiring custom text', () => {
    const field = initDepartmentSelect('department');
    const select = document.getElementById('department') as HTMLSelectElement;
    select.value = 'Software Engineering';
    select.dispatchEvent(new Event('change'));
    expect(field.value()).toBe('Software Engineering');
    expect((document.getElementById('department-other') as HTMLInputElement).disabled).toBe(true);
  });
  it('requires custom text only for Other and preserves departments outside the options', () => {
    const field = initDepartmentSelect('department');
    field.setValue('An existing department outside the list');
    const select = document.getElementById('department') as HTMLSelectElement;
    const input = document.getElementById('department-other') as HTMLInputElement;
    expect(select.value).toBe('__other');
    expect(input.hidden).toBe(false);
    expect(input.required).toBe(true);
    expect(field.value()).toBe('An existing department outside the list');
    input.value = '  Custom department  ';
    expect(field.value()).toBe('Custom department');
    field.setValue('Physics');
    expect(input.disabled).toBe(true);
    expect(input.required).toBe(false);
    expect(field.value()).toBe('Physics');
  });
});
