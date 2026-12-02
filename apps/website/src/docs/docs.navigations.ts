import type { DocsCategory } from './docs.types';

// Organize by reader intent; see README.md for category boundaries.
export const docCategories: DocsCategory[] = [
  {
    titleKey: 'docs.categories.overview',
    sections: [
      {
        titleKey: 'docs.sections.getting-started',
        items: [{ docId: 'index' }],
      },
    ],
  },
  {
    titleKey: 'docs.categories.user-guide',
    sections: [
      {
        titleKey: 'docs.sections.getting-started',
        items: [
          { docId: 'user-guide/introduction' },
          { docId: 'user-guide/advanced-search' },
          { docId: 'user-guide/tagging-rules' },
        ],
      },
    ],
  },
  {
    titleKey: 'docs.categories.self-hosting',
    sections: [
      {
        titleKey: 'docs.sections.getting-started',
        items: [
          {
            docId: 'self-hosting/getting-started',
          },
          {
            docId: 'self-hosting/chosing-a-method',
          },
          {
            docId: 'self-hosting/troubleshooting',
          },
        ],
      },
      {
        titleKey: 'docs.sections.installation',
        items: [
          {
            docId: 'self-hosting/installation/docker',
          },
          {
            docId: 'self-hosting/installation/docker-compose',
          },
          {
            docId: 'self-hosting/installation/from-source',
          },
        ],
      },
      {
        titleKey: 'docs.sections.platforms',
        items: [
          {
            docId: 'self-hosting/installation/umbrel',
          },
          {
            docId: 'self-hosting/installation/hostinger',
          },
          {
            docId: 'self-hosting/installation/nixos',
          },
        ],
      },
      {
        titleKey: 'docs.sections.administration',
        items: [{ docId: 'self-hosting/platform-admin-roles' }],
      },
    ],
  },
  {
    titleKey: 'docs.categories.developers',
    sections: [
      {
        titleKey: 'docs.sections.getting-started',
        items: [{ docId: 'developers/introduction' }],
      },
      {
        titleKey: 'docs.sections.api-reference',
        items: [
          { docId: 'developers/api-authentication' },
          { docId: 'developers/api-endpoints' },
        ],
      },
      {
        titleKey: 'docs.sections.command-line',
        items: [{ docId: 'developers/cli' }],
      },
    ],
  },
  {
    titleKey: 'docs.categories.concepts',
    sections: [
      {
        titleKey: 'docs.sections.overview',
        items: [
          { docId: 'concepts/original-document-preservation' },
          { docId: 'concepts/document-deduplication' },
          { docId: 'concepts/organization-deletion-purge' },
        ],
      },
    ],
  },
];
