/** 官方 Ref2VA 执行正文判定，精炼、直发和校验共用同一合同。 */
export const H3_OFFICIAL_FIELDS = [
  'subject_definitions', 'summary', 'retention_analysis', 'detailed_description',
  'overall_soundscape', 'non_diegetic_music',
] as const;

export function isOfficialH3Prompt(text: string): boolean {
  const body = text.trim();
  if (!/^subject_definitions\s*:/i.test(body)) return false;
  const headings = [...body.matchAll(/^(subject_definitions|summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)\s*:/gim)]
    .map(m => m[1].toLowerCase());
  return headings.length === H3_OFFICIAL_FIELDS.length && headings.every((field, index) => field === H3_OFFICIAL_FIELDS[index]);
}
