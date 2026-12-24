/**
 * The first date a Node process writes out detects the host time zone, once per process: 3-4 s,
 * synchronous, on a saturated machine (D-229, docs/testing-flakes.md D-228 cause 4). Paid here, in the
 * setup of every test worker, so no test's clock runs while it does.
 */
new Date().toISOString();
(globalThis as { dreyFirstDatePaid?: boolean }).dreyFirstDatePaid = true;
