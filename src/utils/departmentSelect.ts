// Common options; "Other / Not listed" keeps the form open to every department.
const DEPARTMENTS = ['Accounting and Finance', 'Architecture', 'Biology', 'Business Management', 'Chemistry', 'Civil Engineering', 'Computer Science', 'Economics', 'Electrical Engineering', 'Information Technology', 'Law', 'Mechanical Engineering', 'Medicine', 'Nursing', 'Pharmacy', 'Physics', 'Mathematics', 'Software Engineering', 'Statistics'];

export function initDepartmentSelect(id: string): { value: () => string; setValue: (value: string) => void } {
  const select = document.getElementById(id) as HTMLSelectElement | null;
  const custom = document.getElementById(`${id}-other`) as HTMLInputElement | null;
  if (select) {
    select.replaceChildren(new Option('Choose your department', ''), ...DEPARTMENTS.map(name => new Option(name, name)), new Option('Other / Not listed', '__other'));
  }
  const sync = () => {
    if (!custom) return;
    const other = select?.value === '__other';
    custom.hidden = !other;
    custom.disabled = !other;
    custom.required = other;
  };
  select?.addEventListener('change', () => { sync(); if (select.value === '__other') custom?.focus(); });
  sync();
  return {
    value: () => (select?.value === '__other' ? custom?.value : select?.value)?.trim() || '',
    setValue(value) {
      if (!select) return;
      if (DEPARTMENTS.includes(value)) select.value = value;
      else { select.value = '__other'; if (custom) custom.value = value; }
      sync();
    },
  };
}
