const { spawnSync } = require('child_process');
const path = require('path');

const testFiles = [
  'tests/api.test.js',
  'tests/stage2.test.js',
  'tests/faculty_portal.test.js',
  'tests/dean_portal.test.js',
  'tests/stage3_e2e_integration.test.js',
  'tests/error_handling.test.js',
  'tests/bulk_delete.test.js',
  'tests/chronological_timetable_sort.test.js',
  'tests/combined_classes_conflict.test.js',
  'tests/dynamic_search_and_directory.test.js',
  'tests/global_smart_search.test.js',
  'tests/live_dashboard_status.test.js',
  'tests/faculty_assignment_foundation.test.js',
  'tests/stage2_sequential_generator.test.js',
  'tests/stage3_controlled_publishing.test.js',
  'tests/intelligent_scheduling_algorithm.test.js',
  'tests/system_e2e_audit.test.js',
  'tests/configure_class_subjects.test.js',
  'tests/super_prompt_2_global_workflow.test.js',
  'tests/autonomous_master_scheduler.test.js',
  'tests/mca_c_and_single_class_generation.test.js',
  'tests/integrated_configuration_and_credit_generator.test.js',
  'tests/multi_subject_and_combined_validation.test.js',
  'tests/super_prompt_bug_fix_and_integration.test.js',
  'tests/weekly_capacity_validation_repair.test.js',
  'tests/credit_based_practical_allocation.test.js',
  'tests/excel_timetable_generator.test.js'
];

console.log('========================================================');
console.log('CampusSynq Academic Timetable — Automated Test Suites');
console.log('========================================================');

for (const file of testFiles) {
  console.log(`\n▶ Running suite: ${file}`);
  const result = spawnSync(process.execPath, ['--test', file], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit'
  });

  if (result.status !== 0) {
    console.error(`\n✖ Test suite failed: ${file} (exit code ${result.status})`);
    process.exit(result.status || 1);
  }
}

console.log('\n========================================================');
console.log(`✔ ALL ${testFiles.length} TEST SUITES PASSED CLEANLY`);
console.log('========================================================\n');
process.exit(0);
