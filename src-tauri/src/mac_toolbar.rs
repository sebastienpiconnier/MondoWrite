//! Barre d'outils native du Mac à l'accueil (novembre 2026, d'après la maquette « Liquid Glass »).
//!
//! Une `NSToolbar` posée sur la fenêtre pendant que la page des projets est affichée : présentation (grille ou
//! liste), recherche, « Nouveau projet » et Réglages. Ses boutons sont ceux du système : sur macOS 26 ils prennent
//! le verre de Liquid Glass sans fenêtre transparente ni API privée (le Mac App Store reste possible).
//! Chaque geste est envoyé à la page par l'événement `mac-toolbar` ({ action, value }) ; la page renvoie l'état
//! (présentation choisie, recherche vidée) par `mac_toolbar_update`. Les libellés viennent de la page (i18n).
//! Ailleurs que sur Mac (et avant macOS 11), `mac_toolbar_set` répond `false` et l'accueil garde sa barre HTML.

use serde::{Deserialize, Serialize};

/// Ce que la page demande : libellés traduits et état du moment.
#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ToolbarSpec {
  pub view_label: String,
  pub grid: String,
  pub list: String,
  pub search: String,
  pub new_project: String,
  pub settings: String,
  /// "grid" ou "list".
  pub view: String,
  pub query: String,
}

/// Geste fait dans la barre : `view` (grid, list), `search` (texte), `new`, `settings`.
#[derive(Serialize, Clone)]
pub struct ToolbarEvent {
  pub action: &'static str,
  pub value: String,
}

#[tauri::command]
pub fn mac_toolbar_set(window: tauri::WebviewWindow, spec: ToolbarSpec) -> bool {
  #[cfg(target_os = "macos")]
  {
    imp::set(window, spec)
  }
  #[cfg(not(target_os = "macos"))]
  {
    let _ = (window, spec);
    false
  }
}

#[tauri::command]
pub fn mac_toolbar_update(window: tauri::WebviewWindow, view: String, query: String) {
  #[cfg(target_os = "macos")]
  imp::update(window, view, query);
  #[cfg(not(target_os = "macos"))]
  let _ = (window, view, query);
}

#[tauri::command]
pub fn mac_toolbar_clear(window: tauri::WebviewWindow) {
  #[cfg(target_os = "macos")]
  imp::clear(window);
  #[cfg(not(target_os = "macos"))]
  let _ = window;
}

#[cfg(target_os = "macos")]
mod imp {
  use super::{ToolbarEvent, ToolbarSpec};
  use objc2::rc::Retained;
  use objc2::runtime::{AnyObject, NSObjectProtocol, ProtocolObject};
  use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
  use objc2_app_kit::{
    NSImage, NSSearchField, NSSearchToolbarItem, NSSegmentSwitchTracking, NSSegmentedControl, NSToolbar, NSToolbarDelegate,
    NSToolbarDisplayMode, NSToolbarFlexibleSpaceItemIdentifier, NSToolbarItem, NSView, NSWindow, NSWindowToolbarStyle,
  };
  use objc2_foundation::{ns_string, NSArray, NSObject, NSOperatingSystemVersion, NSProcessInfo, NSString};
  use std::cell::RefCell;
  use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

  const VIEW: &str = "mw.view";
  const SEARCH: &str = "mw.search";
  const NEW: &str = "mw.new";
  const SETTINGS: &str = "mw.settings";

  pub struct Ivars {
    app: AppHandle,
    spec: RefCell<ToolbarSpec>,
    segmented: RefCell<Option<Retained<NSSegmentedControl>>>,
    field: RefCell<Option<Retained<NSSearchField>>>,
  }

  define_class!(
    // SAFETY : NSObject n'impose rien à ses sous-classes, et `Delegate` n'implémente pas `Drop`.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "MondoWriteHomeToolbar"]
    #[ivars = Ivars]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl NSToolbarDelegate for Delegate {
      #[unsafe(method_id(toolbar:itemForItemIdentifier:willBeInsertedIntoToolbar:))]
      fn item_for(&self, _toolbar: &NSToolbar, ident: &NSString, _flag: bool) -> Option<Retained<NSToolbarItem>> {
        self.make_item(ident)
      }

      #[unsafe(method_id(toolbarDefaultItemIdentifiers:))]
      fn default_items(&self, _toolbar: &NSToolbar) -> Retained<NSArray<NSString>> {
        identifiers()
      }

      #[unsafe(method_id(toolbarAllowedItemIdentifiers:))]
      fn allowed_items(&self, _toolbar: &NSToolbar) -> Retained<NSArray<NSString>> {
        identifiers()
      }
    }

    impl Delegate {
      #[unsafe(method(mwView:))]
      fn mw_view(&self, sender: &NSSegmentedControl) {
        let value = if sender.selectedSegment() == 1 { "list" } else { "grid" };
        self.send("view", value.to_string());
      }

      #[unsafe(method(mwSearch:))]
      fn mw_search(&self, sender: &NSSearchField) {
        self.send("search", sender.stringValue().to_string());
      }

      #[unsafe(method(mwNew:))]
      fn mw_new(&self, _sender: Option<&AnyObject>) {
        self.send("new", String::new());
      }

      #[unsafe(method(mwSettings:))]
      fn mw_settings(&self, _sender: Option<&AnyObject>) {
        self.send("settings", String::new());
      }
    }
  );

  impl Delegate {
    fn new(mtm: MainThreadMarker, app: AppHandle, spec: ToolbarSpec) -> Retained<Self> {
      let this = Self::alloc(mtm).set_ivars(Ivars {
        app,
        spec: RefCell::new(spec),
        segmented: RefCell::new(None),
        field: RefCell::new(None),
      });
      unsafe { msg_send![super(this), init] }
    }

    fn send(&self, action: &'static str, value: String) {
      let _ = self.ivars().app.emit("mac-toolbar", ToolbarEvent { action, value });
    }

    fn make_item(&self, ident: &NSString) -> Option<Retained<NSToolbarItem>> {
      let mtm = self.mtm();
      let spec = self.ivars().spec.borrow().clone();
      let target: &AnyObject = self;
      let key = ident.to_string();
      match key.as_str() {
        VIEW => {
          let grid = symbol("square.grid.2x2", &spec.grid)?;
          let list = symbol("list.bullet", &spec.list)?;
          let images = NSArray::from_retained_slice(&[grid, list]);
          let control = unsafe {
            NSSegmentedControl::segmentedControlWithImages_trackingMode_target_action(
              &images,
              NSSegmentSwitchTracking::SelectOne,
              Some(target),
              Some(sel!(mwView:)),
              mtm,
            )
          };
          control.setToolTip_forSegment(Some(&NSString::from_str(&spec.grid)), 0);
          control.setToolTip_forSegment(Some(&NSString::from_str(&spec.list)), 1);
          control.setSelectedSegment(if spec.view == "list" { 1 } else { 0 });
          let item = NSToolbarItem::initWithItemIdentifier(NSToolbarItem::alloc(mtm), ident);
          item.setLabel(&NSString::from_str(&spec.view_label));
          item.setPaletteLabel(&NSString::from_str(&spec.view_label));
          let view: &NSView = &control;
          item.setView(Some(view));
          *self.ivars().segmented.borrow_mut() = Some(control);
          Some(item)
        }
        SEARCH => {
          let item = NSSearchToolbarItem::initWithItemIdentifier(NSSearchToolbarItem::alloc(mtm), ident);
          item.setLabel(&NSString::from_str(&spec.search));
          item.setPaletteLabel(&NSString::from_str(&spec.search));
          let field = item.searchField();
          field.setPlaceholderString(Some(&NSString::from_str(&spec.search)));
          field.setSendsSearchStringImmediately(true);
          field.setStringValue(&NSString::from_str(&spec.query));
          unsafe {
            field.setTarget(Some(target));
            field.setAction(Some(sel!(mwSearch:)));
          }
          *self.ivars().field.borrow_mut() = Some(field);
          Some(Retained::into_super(item))
        }
        NEW => Some(button(mtm, ident, "plus", &spec.new_project, target, sel!(mwNew:))),
        SETTINGS => Some(button(mtm, ident, "gearshape", &spec.settings, target, sel!(mwSettings:))),
        _ => None,
      }
    }

    fn apply(&self, view: &str, query: &str) {
      if let Some(control) = self.ivars().segmented.borrow().as_ref() {
        control.setSelectedSegment(if view == "list" { 1 } else { 0 });
      }
      // Jamais réécrit pendant la frappe : seulement quand la page a changé la recherche (vidée, par exemple).
      if let Some(field) = self.ivars().field.borrow().as_ref() {
        if field.stringValue().to_string() != query {
          field.setStringValue(&NSString::from_str(query));
        }
      }
      let mut spec = self.ivars().spec.borrow_mut();
      spec.view = view.to_string();
      spec.query = query.to_string();
    }
  }

  fn identifiers() -> Retained<NSArray<NSString>> {
    // SAFETY : constante d'AppKit, toujours définie.
    let flex: &NSString = unsafe { NSToolbarFlexibleSpaceItemIdentifier };
    let view = NSString::from_str(VIEW);
    let search = NSString::from_str(SEARCH);
    let new = NSString::from_str(NEW);
    let settings = NSString::from_str(SETTINGS);
    NSArray::from_slice(&[flex, &*view, &*search, &*new, &*settings])
  }

  fn symbol(name: &str, description: &str) -> Option<Retained<NSImage>> {
    NSImage::imageWithSystemSymbolName_accessibilityDescription(&NSString::from_str(name), Some(&NSString::from_str(description)))
  }

  fn button(mtm: MainThreadMarker, ident: &NSString, image: &str, label: &str, target: &AnyObject, action: objc2::runtime::Sel) -> Retained<NSToolbarItem> {
    let item = NSToolbarItem::initWithItemIdentifier(NSToolbarItem::alloc(mtm), ident);
    let text = NSString::from_str(label);
    item.setLabel(&text);
    item.setPaletteLabel(&text);
    item.setToolTip(Some(&text));
    item.setImage(symbol(image, label).as_deref());
    item.setBordered(true);
    unsafe {
      item.setTarget(Some(target));
      item.setAction(Some(action));
    }
    item
  }

  struct Installed {
    delegate: Retained<Delegate>,
    toolbar: Retained<NSToolbar>,
  }

  thread_local! {
    // La barre ne garde son délégué que faiblement : on le garde ici, sur le fil principal.
    static STATE: RefCell<Option<Installed>> = const { RefCell::new(None) };
  }

  /// SF Symbols, `NSSearchToolbarItem` et le style de barre unifié demandent macOS 11.
  fn supported() -> bool {
    NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(NSOperatingSystemVersion { majorVersion: 11, minorVersion: 0, patchVersion: 0 })
  }

  fn ns_window(window: &WebviewWindow) -> Option<&NSWindow> {
    let ptr = window.ns_window().ok()?;
    if ptr.is_null() {
      return None;
    }
    // SAFETY : Tauri rend l'adresse de la NSWindow de cette fenêtre, vivante tant que la fenêtre l'est.
    Some(unsafe { &*(ptr as *const NSWindow) })
  }

  pub fn set(window: WebviewWindow, spec: ToolbarSpec) -> bool {
    if !supported() {
      return false;
    }
    let app = window.app_handle().clone();
    let target = window.clone();
    app
      .clone()
      .run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else { return };
        let Some(ns_window) = ns_window(&target) else { return };
        STATE.with(|state| {
          let mut state = state.borrow_mut();
          if let Some(installed) = state.as_ref() {
            if ns_window.toolbar().is_some() {
              installed.delegate.apply(&spec.view, &spec.query);
              return;
            }
          }
          let delegate = Delegate::new(mtm, app, spec);
          let toolbar = NSToolbar::initWithIdentifier(NSToolbar::alloc(mtm), ns_string!("MondoWriteHome"));
          toolbar.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
          toolbar.setDisplayMode(NSToolbarDisplayMode::IconOnly);
          toolbar.setAllowsUserCustomization(false);
          ns_window.setToolbarStyle(NSWindowToolbarStyle::Unified);
          ns_window.setToolbar(Some(&toolbar));
          *state = Some(Installed { delegate, toolbar });
        });
      })
      .is_ok()
  }

  pub fn update(window: WebviewWindow, view: String, query: String) {
    let _ = window.app_handle().run_on_main_thread(move || {
      STATE.with(|state| {
        if let Some(installed) = state.borrow().as_ref() {
          installed.delegate.apply(&view, &query);
        }
      });
    });
  }

  pub fn clear(window: WebviewWindow) {
    let target = window.clone();
    let _ = window.app_handle().run_on_main_thread(move || {
      STATE.with(|state| {
        let installed = state.borrow_mut().take();
        if let (Some(installed), Some(ns_window)) = (installed, ns_window(&target)) {
          ns_window.setToolbar(None);
          drop(installed.toolbar);
        }
      });
    });
  }
}
