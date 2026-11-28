import { usePageMeta } from '../hooks/usePageMeta';
import { EmptyState, PageHead } from '../components/ui';

export default function CodeSnippet() {
  usePageMeta('Code Snippet', 'Contoh kode pemanggilan API segera hadir.');
  return (
    <section className="container section">
      <PageHead eyebrow="Pages" title="Code Snippet" />
      <EmptyState title="Coming soon" hint="Contoh kode untuk berbagai bahasa sedang disiapkan." />
    </section>
  );
}
