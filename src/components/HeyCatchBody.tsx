import { correctArticle } from '@/content/blog/heycatch-corrections';
import { cleanArticleHtml, languageProps, splitAfterTakeaways, tableOfContents, type HeyCatchArticle } from '@/lib/heycatch-blog';

/** A HeyCatch article's text, cleaned, with a table of contents after its Key takeaways. Styles: .article-html in globals.css. */
export default function HeyCatchBody({ article }: { article: HeyCatchArticle }) {
  // Each table gets a frame that scrolls sideways on a phone.
  const html = cleanArticleHtml(correctArticle(article.slug, article.content_html))
    .replace(/<table>/g, '<div class="article-table"><table>').replace(/<\/table>/g, '</table></div>');
  const [takeaways, rest] = splitAfterTakeaways(html);
  const contents = tableOfContents(html);
  return (
    <div className="article-html" {...languageProps(article.language)} data-testid="blog-body">
      {takeaways && <div dangerouslySetInnerHTML={{ __html: takeaways }} />}
      {contents.length > 0 && (
        <nav aria-labelledby="blog-contents" data-testid="blog-contents">
          <h2 id="blog-contents">Table of contents</h2>
          <ol>
            {contents.map((c) => (
              <li key={c.id}>
                <a href={`#${c.id}`} dangerouslySetInnerHTML={{ __html: c.html }} />
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div dangerouslySetInnerHTML={{ __html: rest }} />
    </div>
  );
}
