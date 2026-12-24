// dsh-illuminating-skin — BROWSER half.
// GENERATED FILE — built from src/ via `npm run build` (`scripts/build.mjs`).
// Do not edit lib/client.js directly; edit src/ and rebuild.
//
// IntelliJ IDEA (dark / light) in DSH form: one continuous L-shaped slab of
// glass with a colour-switchable centre title-bar glow and inset rounded cards.
//
// Two native render modes:
//   1) standalone  classic DeepSeek Harness agent shell
//   2) bot         ds-bot team shell (.bt-leftcol / .bt-head)
//
// If another full theme (e.g. dsh-claude-style or dsh-islands-ui) is active on
// <body>, detectMode() yields cleanly (html[data-is-yielded]) so the two skins
// never fight over layout or double-paint surfaces.

window.__ModuleLoader__.load({
  id: 'dsh-illuminating-skin',
  factory: () => {
    /* __CSS__ */

    /* __RUNTIME__ */

    return {
      inject: ['theme'],
      apply(ctx) {
        prefs.purgeRetired()

        // Guard against hot-reload re-entry when a prior instance's nodes were
        // not disposed cleanly (prevents duplicated .is-brand / .is-bot-tools).
        if (typeof document.querySelectorAll === 'function') {
          for (const stale of document.querySelectorAll('[' + PLUGIN_ATTR + '="' + PLUGIN_ID + '"]')) {
            if (stale.parentNode !== null) stale.parentNode.removeChild(stale)
          }
        }

        ctx.effect(() => {
          const style = document.createElement('style')
          style.id = STYLE_ID
          style.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
          style.textContent = CSS
          document.head.appendChild(style)
          return () => {
            if (style.parentNode !== null) style.parentNode.removeChild(style)
          }
        }, 'illuminating-skin: stylesheet')

        const bus = createDomBus()
        ctx.effect(() => {
          bus.start()
          return () => bus.dispose()
        }, 'illuminating-skin: dom bus')

        ctx.effect(() => mountModeDetector(bus), 'illuminating-skin: mode detector')
        ctx.effect(() => mountViewsMore(ctx, bus), 'illuminating-skin: views more')
        ctx.effect(() => mountBrandMenu(bus), 'illuminating-skin: brand menu')
        ctx.effect(() => mountHeaderBand(bus), 'illuminating-skin: header band')
        ctx.effect(() => mountWeightMap(), 'illuminating-skin: weight map')

        ctx.effect(() => mountGlowSwitcher(ctx, bus), 'illuminating-skin: glow switcher')
        ctx.effect(() => mountComposerMic(bus), 'illuminating-skin: composer dictation')
        ctx.effect(() => mountComposerDock(bus), 'illuminating-skin: composer dock')
        bus.syncShellAttrs()
      },
    }
  },
})
