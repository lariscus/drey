describe('the Angular suites', () => {
  it('have written the worker\'s first date before any test (test-support/first-date.ts, D-229)', () => {
    expect((globalThis as { dreyFirstDatePaid?: boolean }).dreyFirstDatePaid).toBe(true);
  });
});
