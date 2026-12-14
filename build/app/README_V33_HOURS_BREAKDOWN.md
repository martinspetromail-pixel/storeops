# StoreOps v33 — detailed hours by selected period

Deploy the complete `storeops_deploy` folder to the existing Netlify site. My Hours and Hours & Payroll now offer This week, Last week, Last 7 days, This month, Last month, and custom dates. The chosen inclusive date range controls the summary, weekly breakdown (Monday–Sunday), employee totals for owners, and each scheduled shift's date, store, shift name, start, end, and calculated hours. Overnight shifts show that the end is on the next day.

On phones, shift details appear as readable cards. On a computer, they appear in a table. Owners can export both totals and individual shift details for the selected range. Employees see only their own schedules.

The figures are scheduled hours calculated from shift start and end; StoreOps does not record clock-in/out events or deduct breaks. No Supabase schema migration is needed.

Locally checked: JavaScript syntax, inclusive range and preset dates, overnight duration, employee and owner scope, CSV output, and ZIP integrity. Live signed-in visual verification remains necessary after deployment.
