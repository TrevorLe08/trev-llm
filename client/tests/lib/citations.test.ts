import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatApaEntry, formatApaList, formatBibtexEntry, formatBibtexList, isAcademicSource, type NotebookSourceItem } from '@/lib/citations.ts';

const mk = (id: string, name: string, citation?: NotebookSourceItem['citation'], url?: string): NotebookSourceItem => ({
  id,
  name,
  mime: 'application/pdf',
  size: 1000,
  selected: true,
  note: false,
  url,
  tokens: 500,
  citation,
});

test('BibTeX formats conference, journal, arXiv, escaped special chars, and deduplicates keys', () => {
  const conf = mk('1', 'attention.pdf', {
    title: 'Attention & Memory: 100% Scale_Test',
    authors: ['Ashish Vaswani', 'Noam Shazeer'],
    year: 2017,
    venue: 'Advances in Neural Information Processing Systems (NeurIPS)',
    doi: '10.5555/3295222.3295349',
    arxiv: '1706.03762',
    url: 'https://arxiv.org/abs/1706.03762',
  });
  const journal = mk('2', 'resnet.pdf', {
    title: 'Attention Models Today',
    authors: ['Ashish Vaswani'],
    year: 2017,
    venue: 'Journal of Machine Learning Research',
    doi: '10.1000/jmlr.1',
  });
  const preprint = mk('3', 'preprint.pdf', {
    title: 'Scaling Laws for Neural Language Models',
    authors: ['Jared Kaplan', 'Sam McCandlish'],
    year: 2020,
    arxiv: '2001.08361',
    url: 'https://arxiv.org/abs/2001.08361',
  });

  const bConf = formatBibtexEntry(conf);
  assert.match(bConf, /^@inproceedings\{vaswani2017attention,/);
  assert.match(bConf, /author = \{Ashish Vaswani and Noam Shazeer\}/);
  assert.match(bConf, /title = \{\{Attention \\& Memory: 100\\% Scale\\_Test\}\}/);
  assert.match(bConf, /booktitle = \{Advances in Neural Information Processing Systems \(NeurIPS\)\}/);
  assert.match(bConf, /eprint = \{1706\.03762\}/);

  assert.match(formatBibtexEntry(journal), /^@article\{vaswani2017attention,/);
  assert.match(formatBibtexEntry(preprint), /^@misc\{kaplan2020scaling,/);

  const list = formatBibtexList([conf, journal]);
  assert.match(list, /@inproceedings\{vaswani2017attention,/);
  assert.match(list, /@article\{vaswani2017attentiona,/);
  assert.equal(isAcademicSource(conf), true);
  assert.equal(isAcademicSource(mk('4', 'note.md')), false);
});

test('APA 7th formats single, multiple, 21+ authors, missing year, and DOI vs URL', () => {
  const two = mk('1', 'a.pdf', {
    title: 'Deep Residual Learning',
    authors: ['Kaiming He', 'Xiangyu Zhang'],
    year: 2016,
    venue: 'CVPR',
    doi: '10.1109/CVPR.2016.90',
  });
  assert.equal(
    formatApaEntry(two),
    'He, K., & Zhang, X. (2016). Deep Residual Learning. CVPR. https://doi.org/10.1109/CVPR.2016.90',
  );

  const manyAuthors = Array.from({ length: 22 }, (_, i) => `Alex Smith${i + 1}`);
  const many = mk('2', 'b.pdf', { title: 'Mega Collaboration', authors: manyAuthors, arxiv: '2401.00001' });
  const apaMany = formatApaEntry(many);
  assert.ok(apaMany.includes('... Smith22, A.'));
  assert.ok(!apaMany.includes('Smith20, A.'));
  assert.ok(apaMany.includes('(n.d.).'));
  assert.ok(apaMany.includes('arXiv preprint arXiv:2401.00001.'));

  const webOnly = mk('3', 'blog.md', { title: 'Web Guide', url: 'https://example.com/guide' }, 'https://example.com/guide');
  assert.equal(formatApaList([webOnly]), 'Web Guide. (n.d.). https://example.com/guide');
});
