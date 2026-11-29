// Tailwind 3.4 config used only to generate src/recruitment-utilities.css for the recruitment screens.
// No preflight (the ERP keeps its own base styles). Content = every recruitment template + inline templates.
module.exports = {
  content: [
    'E:/aiprojects/Zatca_website/erp-angular/src/app/features/hr/recruitment/**/*.{html,ts}',
  ],
  corePlugins: { preflight: false },
  theme: { extend: {} },
  plugins: [],
};
