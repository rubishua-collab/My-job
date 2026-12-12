import type { MetadataRoute } from 'next';

// מערכת פרטית: חוסמים את כל מנועי החיפוש
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
