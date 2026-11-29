import { describe, expect, it } from 'vitest';
import { formatReportMarkdown, type IssueReport } from '../../../src/app/support/issueReport';
import { newIssueUrl } from '../../../src/app/support/issueUrl';

const report: IssueReport = {
  type: 'bug',
  area: 'tokens',
  title: '  Tokens vanish & reappear  ',
  description: 'A token disappears when dragged.',
  steps: '1. Drag a token',
  environment: 'Atlas 0.19.0',
  errors: '',
};

describe('newIssueUrl', () => {
  it("opens the fork's new-issue page, filled in with the report", () => {
    const url = new URL(newIssueUrl(report));
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/kunail0804/atlas-vtt/issues/new');
    expect(url.searchParams.get('title')).toBe('Tokens vanish & reappear');
    expect(url.searchParams.get('body')).toBe(formatReportMarkdown(report));
    expect(url.searchParams.get('labels')).toBe('bug');
  });

  it('labels a feature request as an enhancement', () => {
    expect(new URL(newIssueUrl({ ...report, type: 'feature' })).searchParams.get('labels')).toBe('enhancement');
  });

  it('leaves the report out of the link when it goes through the clipboard', () => {
    const body = new URL(newIssueUrl(report, { withBody: false })).searchParams.get('body') ?? '';
    expect(body).not.toContain(report.description);
    expect(body).toContain('Paste the report');
  });
});
