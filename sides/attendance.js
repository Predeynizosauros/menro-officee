// sides/attendance.js - Alan: daily attendance, the workers list, and the payroll summary.
import { attendancePage, workersPage, summaryPage } from "../extras/attendance.js";
export const pages = [attendancePage, workersPage, summaryPage];

import { payrollPage } from "../extras/payroll.js";
pages.push(payrollPage);