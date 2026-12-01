/** The tools shown in the sidebar and on the home page. `path` is the page address. */
export interface ModuleDef {
  path: string
  label: string // sidebar / card text
  title: string // page heading
  description: string // short, for tooltips
  summary: string // one sentence, for the home page card
  icon: 'sign' | 'merge' | 'reorder' | 'compress' | 'convert' | 'export'
  wide?: boolean // uses the full content width (tools that show page previews)
}

/** Home page listing every tool */
export const HOME_PATH = '/'
export const HOME_TITLE = 'PDFMitro'

export const MODULES: ModuleDef[] = [
  {
    path: '/sign-pdf',
    label: 'Sign PDF',
    title: 'Sign a PDF',
    description: 'Stamp a signature on every page',
    summary: 'Stamp a saved signature on every page, then move or resize it on any page.',
    icon: 'sign',
    wide: true,
  },
  {
    path: '/merge-pdfs',
    label: 'Merge PDFs',
    title: 'Merge PDFs',
    description: 'Join several PDFs into one',
    summary: 'Join several PDFs into a single file, in the order you choose.',
    icon: 'merge',
  },
  {
    path: '/reorder-pdf-pages',
    label: 'Reorder pages',
    title: 'Reorder PDF pages',
    description: 'Change the order of the pages in a PDF',
    summary: 'See every page of a PDF and drag the pages into the order you want.',
    icon: 'reorder',
    wide: true,
  },
  {
    path: '/compress-pdf-size',
    label: 'Compress PDF',
    title: 'Compress PDF size',
    description: 'Make a PDF file smaller',
    summary: 'Make a PDF smaller for email or upload: pick a level or enter the size you need.',
    icon: 'compress',
  },
  {
    path: '/convert-to-pdf',
    label: 'Convert to PDF',
    title: 'Convert to PDF',
    description: 'Turn images and documents into a PDF',
    summary: 'Turn images, Word, Excel, PowerPoint and text files into one PDF.',
    icon: 'convert',
  },
  {
    path: '/convert-from-pdf',
    label: 'Convert from PDF',
    title: 'Convert from PDF',
    description: 'Turn a PDF into JPG, Word, PowerPoint, Excel or PDF/A',
    summary: 'Turn a PDF into JPG images, Word, PowerPoint, Excel or PDF/A.',
    icon: 'export',
  },
]
