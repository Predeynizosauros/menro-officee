// sides/payroll.js - Alan: payroll batch location tracking only.
import { payrollPage } from "../extras/payroll.js";
import { tasksPage } from "../extras/tasks.js";
import { trashPage } from "../extras/trash.js";

export const pages = [payrollPage];


pages.push(tasksPage);
pages.push(trashPage);