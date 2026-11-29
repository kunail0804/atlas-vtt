import { ATLAS_REPOSITORY_URL } from './forkLinks';
import { formatReportMarkdown, type IssueReport } from './issueReport';

/** GitHub refuses longer links to its new-issue page; a report that does not fit goes through the clipboard. */
export const MAX_ISSUE_URL_LENGTH = 8000;

/** The issue's text when the report itself goes through the clipboard. */
const PASTE_HERE = '<!-- Paste the report Atlas copied to your clipboard here. -->\n';

/** The fork's new-issue page, filled in with `report`: GitHub's own form, nothing is sent until the reporter posts it. */
export function newIssueUrl(report: IssueReport, { withBody = true }: { withBody?: boolean } = {}): string {
  const params = new URLSearchParams({
    title: report.title.trim(),
    body: withBody ? formatReportMarkdown(report) : PASTE_HERE,
    labels: report.type === 'feature' ? 'enhancement' : 'bug',
  });
  return `${ATLAS_REPOSITORY_URL}/issues/new?${params.toString()}`;
}
