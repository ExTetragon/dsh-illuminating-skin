// dsh-illuminating-skin — BROWSER half.
// GENERATED FILE — built from src/ via `npm run build` (`scripts/build.mjs`).
// Do not edit lib/client.js directly; edit src/ and rebuild.
//
// Flat card-style frosted-glass skin (dark / light) for DSH: one continuous
// L-shaped slab of glass with a colour-switchable centre title-bar glow and
// inset rounded cards.
//
// Supported render shells:
//   1) standalone  classic DeepSeek Harness agent shell
//   2) bot         compatible ds-bot team shell (.bt-leftcol / .bt-head)
//
// If another full theme (e.g. dsh-claude-style or dsh-islands-ui) is active on
// <body>, detectMode() yields cleanly (html[data-is-yielded]) so the two skins
// never fight over layout or double-paint surfaces.

window.__ModuleLoader__.load({
  id: 'dsh-illuminating-skin',
  factory(require) {
    const safeRequire = (id) => {
      if (typeof require !== 'function') return null
      try { return require(id) } catch (error) { return null }
    }
    const React = safeRequire('react')
    const ReactDOM = safeRequire('react-dom')
    const ReactDOMClient = safeRequire('react-dom/client')
    const UIPrimitives = safeRequire('@deepseek-ai/dsh-client-ui-primitives')

    /* __VERSION__ */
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

        // Detect Web vs Desktop surface before stylesheet injection so first paint
        // never flashes a bogus 40px/138px Windows titlebar offset on Web/macOS.
        ctx.effect(() => mountSurface(window), 'illuminating-skin: surface')
        ctx.effect(() => prefs.installStorageSync(window), 'illuminating-skin: storage sync')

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

        const sessionBridge = createSessionStatsBridge()
        if (typeof ctx.inject === 'function') {
          ctx.inject(['uiSession'], (scope) => {
            if (!scope || !scope.uiSession) return
            return sessionBridge.attach(scope.uiSession)
          })
        }

        ctx.effect(() => mountModeDetector(bus), 'illuminating-skin: mode detector')
        ctx.effect(() => mountWindowTitle(ctx, bus), 'illuminating-skin: window title')
        ctx.effect(() => mountSidebarPins(ctx, bus), 'illuminating-skin: sidebar pins')
        ctx.effect(() => mountViewsMore(ctx, bus), 'illuminating-skin: views more')
        ctx.effect(() => mountBrandMenu(bus), 'illuminating-skin: brand menu')
        ctx.effect(() => mountHeaderBand(bus), 'illuminating-skin: header band')
        ctx.effect(() => mountWeightMap(bus), 'illuminating-skin: weight map')

        const caretCtrl = createSmoothCaretController(bus)
        const usageStore = createUsageClientStore(ctx)
        ctx.effect(() => () => usageStore.dispose(), 'illuminating-skin: usage client store')

        const modelPickerCtrl = createModelPickerController({
          React,
          ReactDOM,
          ctx,
          bus,
          prefStore: prefs,
        })
        const contextPulseCtrl = createContextPulseController({
          React,
          ReactDOM,
          ctx,
          bus,
          prefStore: prefs,
          usageStore,
        })
        const homeGuideCtrl = createHomeGuideController({
          React,
          ReactDOM,
          ReactDOMClient,
          ctx,
          bus,
          prefStore: prefs,
        })
        const settingsLink = registerSettingsSection({
          React,
          UIPrimitives,
          ctx,
          prefStore: prefs,
          sessionBridge,
          modelPickerCtrl,
          usageStore,
          pluginVersion: PLUGIN_VERSION,
        })
        ctx.effect(() => () => settingsLink.dispose(), 'illuminating-skin: settings link')

        ctx.effect(() => mountGlowSwitcher(ctx, bus, settingsLink), 'illuminating-skin: glow switcher')
        ctx.effect(() => mountComposerMic(bus), 'illuminating-skin: composer dictation')
        ctx.effect(() => mountComposerDock(bus, sessionBridge), 'illuminating-skin: composer dock')
        ctx.effect(() => caretCtrl.mount(), 'illuminating-skin: smooth caret')
        const offModelPicker = modelPickerCtrl.mount()
        ctx.effect(() => () => offModelPicker(), 'illuminating-skin: model picker')
        const offContextPulse = contextPulseCtrl.mount()
        ctx.effect(() => () => offContextPulse(), 'illuminating-skin: context pulse')
        const offHomeGuide = homeGuideCtrl.mount()
        ctx.effect(() => () => offHomeGuide(), 'illuminating-skin: home guide')
        bus.syncShellAttrs()
      },
    }
  },
})
