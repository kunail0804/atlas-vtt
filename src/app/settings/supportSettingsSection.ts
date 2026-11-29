import { ATLAS_REPOSITORY_URL } from '../support/forkLinks';
import type { IssueReporter } from '../support/IssueReporter';
import type { AtlasSettingSection } from './settingSections';
import { t } from '../i18n';
import { addSettingButton } from '../ui/atlasButton';

export function supportSettingsSection(reporter: IssueReporter): AtlasSettingSection {
  return {
    heading: t('settings.support.heading'),
    rows: [
      {
        name: t('settings.support.reportIssue'),
        desc: t('settings.support.reportIssueDesc'),
        aliases: ['bug', 'crash', 'problem', 'feedback', 'github', 'support'],
        render: setting => {
          addSettingButton(setting, { text: t('settings.support.reportIssue'), onClick: () => reporter.open({ type: 'bug' }) });
        },
      },
      {
        name: t('settings.support.suggestFeature'),
        desc: t('settings.support.suggestFeatureDesc'),
        aliases: ['idea', 'request', 'enhancement'],
        render: setting => {
          addSettingButton(setting, { text: t('settings.support.suggestFeature'), onClick: () => reporter.open({ type: 'feature' }) });
        },
      },
      {
        name: 'GitHub',
        desc: t('settings.support.githubDesc'),
        aliases: ['github', 'source code', 'repository', 'releases'],
        render: setting => {
          addSettingButton(setting, { text: t('settings.support.openGithub'), onClick: () => { window.open(ATLAS_REPOSITORY_URL); } });
        },
      },
    ],
  };
}
