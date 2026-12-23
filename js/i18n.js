/**
 * @class FluxI18n
 * @description Lightweight, extensible internationalization (i18n) engine for Flux Workspace.
 * Supports automatic browser language detection ('auto'), English ('en'), Italian ('it'),
 * and runtime locale registration via registerLocale().
 */
class FluxI18n {
    constructor() {
        this.storageKey = 'flux-language';
        this.mode = 'auto';
        this.resolvedLang = 'en';
        this.listeners = new Set();

        this.localeLabels = {
            en: 'English',
            it: 'Italiano'
        };

        this.locales = {
            en: {
                // Common
                'common.cancel': 'Cancel',
                'common.save': 'Save',
                'common.create': 'Create',
                'common.rename': 'Rename',
                'common.delete': 'Delete',
                'common.duplicate': 'Duplicate',
                'common.open': 'Open',
                'common.close': 'Close',
                'common.apply': 'Apply',
                'common.confirm': 'Confirm',
                'common.later': 'Later',
                'common.back': 'Back',
                'common.go': 'Go',
                'common.on': 'On',
                'common.off': 'Off',
                'common.auto': 'Auto',
                'common.system': 'System',
                'common.mixed': 'Mixed',
                'common.empty': 'Empty',
                'common.color': 'Color',
                'common.size': 'Size',
                'common.height': 'Height',
                'common.thickness': 'Thickness',
                'common.widthShort': 'W',
                'common.heightShort': 'H',
                'common.opacity': 'Opacity',
                'common.untitledProject': 'Untitled Project',
                'common.initialBoard': 'Initial Board',
                'common.boardN': 'Board {n}',

                // Top Navigation
                'nav.home': 'Home',
                'nav.gemini': 'Gemini',
                'nav.geminiTitle': 'Open Gemini Companion',
                'nav.exportFlux': 'Export .flux',
                'nav.settings': 'Settings',
                'nav.toggleNav': 'Toggle Navigation',
                'nav.menu': 'Menu',
                'nav.library': 'Library',
                'nav.undo': 'Undo',
                'nav.redo': 'Redo',

                // Home Screen
                'home.subtitle': 'Digital Workspace',
                'home.continue': 'Continue',
                'home.continueNamed': 'Continue: {name}',
                'home.newWorkspace': 'New Workspace',
                'home.fileSystem': 'File System',

                // Library Popup
                'library.title': 'Library',
                'library.tabBoards': 'Boards',
                'library.tabScenes': 'Scenes',
                'library.tabDocuments': 'Documents',
                'library.tabTimers': 'Timers',
                'library.boards': 'Boards',
                'library.scenes': 'Scenes',
                'library.documents': 'Documents',
                'library.timers': 'Timers',
                'library.emptyScenes': 'No scenes saved in this board',
                'library.emptyDocuments': 'No PDFs in this board',
                'library.emptyTimers': 'No timers yet',
                'library.newBoard': 'New Board',
                'library.newScene': 'New Scene',
                'library.newTimer': 'New Timer',
                'library.updateSceneTitle': 'Update to current view',
                'library.backgroundAudio': 'Background Audio',
                'library.backgroundAudioTitle': 'Keeps timers active & ringing in background on iOS/iPadOS',
                'library.promptRenameBoard': 'Rename Board',
                'library.confirmDeleteBoard': 'Are you sure you want to delete "{name}"?',
                'library.confirmDeleteLastBoard': '"{boardName}" is the last board in "{projectName}". Deleting it will delete this workspace. Continue?',
                'library.boardOptions': 'Board Options',
                'library.boardGridLabel': 'Grid Type',
                'library.boardGridDefault': 'Default (Settings)',
                'library.boardGridNone': 'None',
                'library.promptNewScene': 'Save Current Section as Scene',
                'library.defaultSceneName': 'Scene {n}',
                'library.toastSceneSaved': 'Scene "{name}" saved',
                'library.toastSceneUpdated': 'Scene "{name}" updated',
                'library.promptRenameScene': 'Rename Scene',
                'library.confirmDeleteScene': 'Are you sure you want to delete scene "{name}"?',

                // Timers
                'timers.newTitle': 'New Timer',
                'timers.labelPlaceholder': 'Timer label (e.g. Focus)',
                'timers.hours': 'Hours',
                'timers.minutes': 'Min',
                'timers.seconds': 'Sec',
                'timers.startTimer': 'Start Timer',
                'timers.completeTitle': 'Timer Complete',
                'timers.timesUp': "Time's up",
                'timers.addMinuteTitle': 'Add 1 minute',
                'timers.stop': 'Stop',
                'timers.stopAlarm': 'Stop Alarm',
                'timers.pause': 'Pause',
                'timers.start': 'Start',
                'timers.reset': 'Reset',
                'timers.singleTitle': 'Timer',
                'timers.defaultName': 'Timer {n}',
                'timers.presetName': '{mins}m Timer',
                'timers.invalidDuration': 'Set a duration greater than 0s',
                'timers.promptRename': 'Rename Timer',
                'timers.manyCompleteTitle': '{count} Timers Complete',
                'timers.durationFinished': '{duration} finished',
                'timers.manyFinished': '{count} timers finished',
                'timers.notifTitle': 'Flux Timer',
                'timers.notifBody': "{label} — Time's up!",
                'timers.mediaDone': '{name} — Done!',
                'timers.mediaArtist': 'Flux Workspace Timer',
                'timers.emptyList': 'No timers yet. Tap a preset or + New Timer.',

                // Main Toolbar
                'toolbar.select': 'Select',
                'toolbar.pan': 'Pan',
                'toolbar.pen': 'Pen',
                'toolbar.line': 'Line',
                'toolbar.shapes': 'Shapes',
                'toolbar.text': 'Text',
                'toolbar.image': 'Image',
                'toolbar.attachment': 'Attachment',
                'toolbar.copy': 'Copy Selected (Ctrl/Cmd + C)',
                'toolbar.paste': 'Paste (Ctrl/Cmd + V)',

                // Contextual Edit Bar
                'edit.color': 'Color',
                'edit.borderColor': 'Border Color',
                'edit.highlightColor': 'Highlight Color',
                'edit.highlighterColor': 'Highlighter Color',
                'edit.fillColor': 'Fill color',
                'edit.editText': 'Edit Text',
                'edit.decreaseSize': 'Decrease Size',
                'edit.increaseSize': 'Increase Size',
                'edit.alignLeft': 'Align Left',
                'edit.alignCenter': 'Align Center',
                'edit.alignRight': 'Align Right',
                'edit.changeThickness': 'Change thickness',
                'edit.changeHeight': 'Change height',
                'edit.penType': 'Pen Type',
                'edit.penTypePen': 'Pen Type: Pen',
                'edit.penTypeHighlighter': 'Pen Type: Highlighter',
                'edit.solid': 'Solid',
                'edit.dashed': 'Dashed',
                'edit.dotted': 'Dotted',
                'edit.hlText': 'Text Highlight',
                'edit.hlLine': 'Horizontal Line Highlight',
                'edit.hlRect': 'Rectangle Highlight',
                'edit.eraser': 'Stroke Eraser (Tap or drag over strokes to erase)',
                'edit.eraserActivePen': 'Stroke Eraser Active (Tap to return to Pen)',
                'edit.eraserActiveHighlighter': 'Stroke Eraser Active (Tap to return to Highlighter)',
                'edit.arrowStart': 'Arrow Start',
                'edit.arrowEnd': 'Arrow End',
                'edit.snapAngle': 'Snap 45° / Orthogonal (Horizontal, Vertical, Diagonal)',
                'edit.snapEndpoints': 'Magnetic Endpoint Snap (Snap to other line endpoints)',
                'edit.lock': 'Lock',
                'edit.unlock': 'Unlock',
                'edit.moveToolbar': 'Move Toolbar',

                // Modals: Color, Stroke, Shapes, Image, Pen Type, Position
                'modal.color.title': 'Color',
                'modal.color.white': 'White',
                'modal.color.black': 'Black',
                'modal.color.empty': 'Empty',
                'modal.color.pagesAria': 'Color pages',
                'modal.color.swatches': 'Swatches',
                'modal.color.spectrum': 'Custom Spectrum',
                'modal.color.hexAria': 'Hex Color',
                'modal.color.coralRed': 'Coral Red',
                'modal.color.crimson': 'Crimson',
                'modal.color.orange': 'Orange',
                'modal.color.amber': 'Amber',
                'modal.color.yellow': 'Yellow',
                'modal.color.lime': 'Lime',
                'modal.color.emerald': 'Emerald',
                'modal.color.teal': 'Teal',
                'modal.color.cyan': 'Cyan',
                'modal.color.skyBlue': 'Sky Blue',
                'modal.color.royalBlue': 'Royal Blue',
                'modal.color.indigo': 'Indigo',
                'modal.color.lavender': 'Lavender',
                'modal.color.violet': 'Violet',
                'modal.color.pink': 'Pink',
                'modal.color.rose': 'Rose',
                'modal.color.silverGray': 'Silver Gray',
                'modal.color.slateGray': 'Slate Gray',

                'modal.shapes.title': 'Add Shape',
                'modal.shapes.rect': 'Rectangle',
                'modal.shapes.circle': 'Circle',
                'modal.shapes.triangle': 'Triangle',
                'modal.shapes.diamond': 'Diamond',
                'modal.shapes.hexagon': 'Hexagon',
                'modal.shapes.star': 'Star',

                'modal.image.title': 'Add Image',
                'modal.image.clipboard': 'Paste from Clipboard',
                'modal.image.file': 'Choose from Device',

                'modal.penType.title': 'Pen Type',
                'modal.penType.pen': 'Pen',
                'modal.penType.highlighter': 'Highlighter',

                'modal.toolbarPos.title': 'Toolbar Position',
                'modal.toolbarPos.top': 'Top',
                'modal.toolbarPos.bottom': 'Bottom',
                'modal.toolbarPos.left': 'Left',
                'modal.toolbarPos.right': 'Right',
                'modal.toolbarPos.moveTop': 'Move to Top',
                'modal.toolbarPos.moveBottom': 'Move to Bottom',
                'modal.toolbarPos.moveLeft': 'Move to Left',
                'modal.toolbarPos.moveRight': 'Move to Right',

                // Modals: Update & External Link
                'modal.update.title': 'Update Available',
                'modal.update.desc': 'A new version of Flux is available. Update now to get the latest features and performance improvements. Your notes and boards will be safely preserved.',
                'modal.update.now': 'Update Now',
                'modal.update.updating': 'Updating...',

                'modal.link.title': 'Open Link',
                'modal.link.desc': 'Do you want to open this external page?',
                'modal.link.openPage': 'Open Page',

                // Editors
                'editor.textTitle': 'Text Editor',
                'editor.markdownTitle': 'Markdown Editor',
                'editor.optionsTooltip': 'Editor Options',
                'editor.headingsIndex': 'Headings Index',
                'editor.headingsTitle': 'Headings',
                'editor.splitScreen': 'Split Screen',
                'editor.fullScreen': 'Full Screen',
                'editor.saveAndClose': 'Save & Close',
                'editor.saveAndCloseAria': 'Save and Close',
                'editor.plainPlaceholder': 'New Text\nType here...',
                'editor.mdPlaceholder': '# New Text\nType **Markdown** or $LaTeX$ here...',
                'editor.coverTopbar': 'Cover Top Bar',
                'editor.coverTopbarAria': 'Cover Whiteboard Top Bar',
                'editor.noHeadings': 'No headings (H1–H3) found',

                // Split Screen
                'split.switchHalf': 'Switch Half',
                'split.switchRight': 'Switch to Right Half',
                'split.switchLeft': 'Switch to Left Half',
                'split.switchBottom': 'Switch to Bottom Half',
                'split.switchTop': 'Switch to Top Half',

                'editor.md.bold': 'Bold (Ctrl/Cmd + B)',
                'editor.md.italic': 'Italic (Ctrl/Cmd + I)',
                'editor.md.underline': 'Underline (Ctrl/Cmd + U)',
                'editor.md.strike': 'Strikethrough',
                'editor.md.h1': 'Heading 1',
                'editor.md.h2': 'Heading 2',
                'editor.md.h3': 'Heading 3',
                'editor.md.list': 'Bullet List',
                'editor.md.orderedList': 'Numbered List',
                'editor.md.task': 'Task List',
                'editor.md.outdent': 'Outdent',
                'editor.md.indent': 'Indent',
                'editor.md.mathInline': 'Inline Math ($...$)',
                'editor.md.mathBlock': 'Block Math ($$...$$)',
                'editor.md.backslash': 'Backslash (\\)',
                'editor.md.quote': 'Blockquote',
                'editor.md.inlineCode': 'Inline Code',
                'editor.md.code': 'Code Block',
                'editor.md.table': 'Table',
                'editor.md.link': 'Link',
                'editor.md.hr': 'Horizontal Divider',

                'editor.latex.title': 'LaTeX Equation Editor',
                'editor.latex.placeholder': 'Type LaTeX equation...',
                'editor.latex.openBrace': 'Open Brace',
                'editor.latex.closeBrace': 'Close Brace',
                'editor.latex.parens': 'Parentheses',
                'editor.latex.brackets': 'Brackets',
                'editor.latex.abs': 'Absolute Value',
                'editor.latex.norm': 'Norm',
                'editor.latex.frac': 'Fraction',
                'editor.latex.sqrt': 'Square Root',
                'editor.latex.nthRoot': 'N-th Root',
                'editor.latex.power': 'Power',
                'editor.latex.subscript': 'Subscript',
                'editor.latex.matrix': 'Matrix 2x2',
                'editor.latex.cases': 'Cases / Piecewise',
                'editor.latex.aligned': 'Aligned System',
                'editor.latex.integral': 'Definite Integral',
                'editor.latex.sum': 'Summation',
                'editor.latex.prod': 'Product',
                'editor.latex.lim': 'Limit',
                'editor.latex.pdv': 'Partial Derivative',
                'editor.latex.partial': 'Partial',
                'editor.latex.nabla': 'Nabla / Gradient',
                'editor.latex.reals': 'Real Numbers',
                'editor.latex.naturals': 'Natural Numbers',
                'editor.latex.integers': 'Integers',
                'editor.latex.complex': 'Complex Numbers',
                'editor.latex.vec': 'Vector',
                'editor.latex.mathbf': 'Bold Math',
                'editor.latex.textMode': 'Text Mode',
                'editor.latex.infty': 'Infinity',
                'editor.latex.pm': 'Plus-Minus',
                'editor.latex.times': 'Times',
                'editor.latex.cdot': 'Dot Product',
                'editor.latex.equals': 'Equals',
                'editor.latex.neq': 'Not Equal',
                'editor.latex.approx': 'Approximately Equal',
                'editor.latex.le': 'Less or Equal',
                'editor.latex.ge': 'Greater or Equal',
                'editor.latex.in': 'Element Of',
                'editor.latex.to': 'Arrow Right',
                'editor.latex.implies': 'Implies',
                'editor.latex.pi': 'Pi',
                'editor.latex.alpha': 'Alpha',
                'editor.latex.beta': 'Beta',
                'editor.latex.gamma': 'Gamma',
                'editor.latex.theta': 'Theta',
                'editor.latex.lambda': 'Lambda',
                'editor.latex.sigma': 'Sigma',
                'editor.latex.delta': 'Delta',

                // Settings
                'settings.title': 'Settings',
                'settings.backAria': 'Back to Settings',
                'settings.cat.appearance.title': 'Appearance',
                'settings.cat.appearance.desc': 'Theme, language, top margin, top bar layout, Gemini button',
                'settings.cat.ui-style.title': 'UI Style',
                'settings.cat.board.title': 'Board',
                'settings.cat.board.desc': 'Grid, hold gestures, and measurement units',
                'settings.cat.editor.title': 'Editor',
                'settings.cat.editor.desc': 'Markdown editor, syntax highlighting, and palm rejection',
                'settings.cat.pdf.title': 'PDF Viewer',
                'settings.cat.pdf.desc': 'Navigation arrows timeout and toolbar position',
                'settings.cat.performance.title': 'Performance',
                'settings.cat.performance.desc': 'Spatial blocks and zoom optimization',
                'settings.cat.shortcuts.title': 'Keyboard Shortcuts',
                'settings.cat.shortcuts.desc': 'Tools, navigation, and viewer keys',
                'settings.cat.updates.title': 'Updates & Version',
                'settings.cat.updates.desc': 'Check for updates without losing data',
                'settings.cat.system.title': 'System',
                'settings.cat.system.desc': 'Reset app caches and local data',

                // Settings -> Appearance
                'settings.appearance.theme': 'Theme',
                'settings.appearance.themeDark': 'Dark',
                'settings.appearance.themeLight': 'Light',
                'settings.appearance.themeSystem': 'System',
                'settings.appearance.language': 'Language',
                'settings.appearance.langSystem': 'System',
                'settings.appearance.langEn': 'English',
                'settings.appearance.langIt': 'Italiano',
                'settings.appearance.uiStyle': 'UI Style',
                'settings.appearance.uiStyleDesc': 'Choose the visual style for Flux. Each style adapts seamlessly to Dark, Light, and System modes.',
                'settings.appearance.topMargin': 'Interface Top Margin',
                'settings.appearance.activeWhen': 'Active When',
                'settings.appearance.portrait': 'Portrait',
                'settings.appearance.landscape': 'Landscape',
                'settings.appearance.both': 'Both',
                'settings.appearance.marginHeight': 'Margin Height',
                'settings.appearance.topMarginDesc': 'Adds customizable top spacing to avoid camera notches and status bars. May be necessary on iOS 27+ and iPadOS 26+.',
                'settings.appearance.topBarLayout': 'Top Bar Layout',
                'settings.appearance.libLeft': 'Library Left',
                'settings.appearance.libRight': 'Library Right',
                'settings.appearance.topBarLayoutDesc': 'Choose whether Library & Undo/Redo appear on the left and Home/Save/Settings on the right, or swapped.',
                'settings.appearance.showGemini': 'Show Gemini Button',
                'settings.appearance.showGeminiDesc': 'Shows the Gemini quick-launch button in the top navigation bar.',

                // UI Presets
                'preset.default.label': 'Flux Glass',
                'preset.default.desc': 'Default translucent glassmorphic interface',
                'preset.sharp.label': 'Minimal Crisp',
                'preset.sharp.desc': 'Clean flat surfaces with sharp corners and crisp hairlines',
                'preset.compact.label': 'Compact Pro',
                'preset.compact.desc': 'High-density compact toolbars and controls',
                'preset.orange.label': 'Flux Orange',
                'preset.orange.desc': 'White or dark workspace with warm orange accents',

                // Settings -> Board
                'settings.board.showGrid': 'Show Background Grid',
                'settings.board.gridType': 'Grid Type',
                'settings.board.gridDots': 'Dots',
                'settings.board.gridSquares': 'Squares',
                'settings.board.gridLines': 'Lines',
                'settings.board.dotSpacing': 'Dot Spacing',
                'settings.board.dotSpacingDesc': 'Adjust the distance between each dot on the board.',
                'settings.board.dotVisibility': 'Dot Visibility',
                'settings.board.squareSize': 'Square Size',
                'settings.board.squareSizeDesc': 'Adjust the width and height of each square cell.',
                'settings.board.squareVisibility': 'Square Visibility',
                'settings.board.lineSpacing': 'Line Spacing',
                'settings.board.lineSpacingDesc': 'Adjust the vertical space between horizontal lines.',
                'settings.board.lineVisibility': 'Line Visibility',
                'settings.board.gridOpacityDesc': 'Adjust the opacity of the selected grid style.',
                'settings.board.unit': 'Measurement Unit',
                'settings.board.unitDesc': 'Unit used to display width and height of the selection rectangle (96 DPI standard).',
                'settings.board.unitName.px': 'Pixels',
                'settings.board.unitName.mm': 'Millimeters',
                'settings.board.unitName.cm': 'Centimeters',
                'settings.board.unitName.m': 'Meters',
                'settings.board.unitName.in': 'Inches',
                'settings.board.unitName.ft': 'Feet',
                'settings.board.unitName.yd': 'Yards',
                'settings.board.unitName.pt': 'Points',
                'settings.board.holdSelect': 'Hold to Select',
                'settings.board.holdSelectDesc': 'Removes the Select tool from the toolbar. Press and hold on the board to select or marquee-select elements.',
                'settings.board.holdDuration': 'Hold Duration',
                'settings.board.progressRing': 'Progress Ring',
                'settings.board.lpFade': 'Fade In',
                'settings.board.lpInstant': 'Instant',
                'settings.board.lpDesc': 'Choose whether the circular hold indicator is hidden, fades in smoothly, or appears immediately.',
                'settings.board.holdStraighten': 'Hold to Straighten',
                'settings.board.holdStraightenDesc': 'Hold still at the end of a pen stroke to automatically snap it into a straight line.',
                'settings.board.rememberColors': 'Remember Last Element Color',
                'settings.board.rememberColorsDesc': 'When enabled, new lines, shapes (stroke and fill), text, formulas, and PDF cards use the last color applied to that element type.',

                // Settings -> Editor
                'settings.editor.markdown': 'Markdown Editor',
                'settings.editor.markdownDesc': 'Enable rich Markdown and inline LaTeX formatting in the text editor. When disabled, a classic plain text editor is used.',
                'settings.editor.syntax': 'Syntax Highlighting',
                'settings.editor.syntaxDesc': 'Colors headings, bold, italic, underline, and formulas inside the Markdown text editor.',
                'settings.editor.palm': 'Palm Rejection (Handwriting)',
                'settings.editor.palmStylus': 'Stylus Only',
                'settings.editor.palmDesc': "In Auto mode, once Apple Pencil or a tablet stylus is detected, palms won't draw lines while 1-finger panning and 2-finger pinch & zoom remain active between strokes.",

                // Settings -> PDF Viewer
                'settings.pdf.navMode': 'Page Navigation',
                'settings.pdf.navModeArrows': 'Arrows',
                'settings.pdf.navModeEdges': 'Tap Edges',
                'settings.pdf.navModeDesc': 'Choose between floating arrow buttons or tapping the left and right edges of the PDF viewer to turn pages.',
                'settings.pdf.edgeWidth': 'Edge Zone Width',
                'settings.pdf.edgeWidthDesc': 'Width of the left and right edge areas sensitive to tap for turning pages (up to 35% of the viewer width).',
                'settings.pdf.navTimeout': 'Navigation Arrows Timeout',
                'settings.pdf.alwaysVisible': 'Always Visible',
                'settings.pdf.navTimeoutDesc': 'Time in seconds before the previous/next page arrows fade out inside the PDF viewer. Set to 0s to keep them always visible.',
                'settings.pdf.toolbarPos': 'Toolbar Position',
                'settings.pdf.toolbarPosDesc': 'Choose whether the PDF viewer annotation toolbar is docked at the bottom or top.',

                // Settings -> Performance
                'settings.perf.activeBlocks': 'Show Active Blocks',
                'settings.perf.lod': 'Zoom Optimization',
                'settings.perf.lodDesc': 'Simplifies text and documents when zooming out to improve performance.',

                // Settings -> Shortcuts
                'settings.shortcuts.general': 'General',
                'settings.shortcuts.saveProject': 'Save Project',
                'settings.shortcuts.toggleLibrary': 'Toggle Library (Boards & Scenes)',
                'settings.shortcuts.undo': 'Undo',
                'settings.shortcuts.redo': 'Redo',
                'settings.shortcuts.tools': 'Tools',
                'settings.shortcuts.selectTool': 'Select Tool',
                'settings.shortcuts.panTool': 'Pan Tool',
                'settings.shortcuts.penTool': 'Pen Tool',
                'settings.shortcuts.lineTool': 'Line Tool',
                'settings.shortcuts.shapes': 'Shapes',
                'settings.shortcuts.textNote': 'Text Note',
                'settings.shortcuts.latexFormula': 'LaTeX Formula',
                'settings.shortcuts.insertImage': 'Insert Image',
                'settings.shortcuts.canvasSelection': 'Canvas & Selection',
                'settings.shortcuts.duplicateSelected': 'Duplicate Selected',
                'settings.shortcuts.lockUnlock': 'Lock / Unlock Selected',
                'settings.shortcuts.deleteSelected': 'Delete Selected',
                'settings.shortcuts.panCanvas': 'Pan Canvas',
                'settings.shortcuts.zoomCanvas': 'Zoom Canvas',
                'settings.shortcuts.editTextFormula': 'Edit Text / Formula',
                'settings.shortcuts.deselectCancel': 'Deselect / Cancel',
                'settings.shortcuts.editorsComments': 'Editors & Comments',
                'settings.shortcuts.saveCloseEditor': 'Save & Close Editor',
                'settings.shortcuts.indent4': 'Indent (4 spaces)',
                'settings.shortcuts.pdfViewer': 'PDF Viewer',
                'settings.shortcuts.minimizeRestore': 'Minimize / Restore',
                'settings.shortcuts.nextPrevPage': 'Next / Previous Page',
                'settings.shortcuts.deleteAnnotation': 'Delete Annotation',
                'settings.shortcuts.closeViewer': 'Close Viewer',
                'settings.shortcuts.keySpace': 'Space',
                'settings.shortcuts.keyDrag': 'Drag',
                'settings.shortcuts.keyScroll': 'Scroll',
                'settings.shortcuts.keyDoubleClick': 'Double Click',

                // Settings -> Updates & System
                'settings.updates.desc': 'Download the latest version of Flux from the network without losing your notes, boards, or settings.',
                'settings.updates.btn': 'Update App (Keep Data)',
                'settings.system.desc': 'Force reset and clear all local caches and saved boards.',
                'settings.system.btn': '⚠️ Reset App & Update',

                // PDF Viewer UI (index.html)
                'pdf.docOptionsTitle': 'Document Options',
                'pdf.searchTitle': 'Search in PDF',
                'pdf.searchPlaceholder': 'Search in PDF...',
                'pdf.searchPrev': 'Previous Match',
                'pdf.searchNext': 'Next Match',
                'pdf.searchClose': 'Close Search',
                'pdf.zoomTitle': 'Zoom',
                'pdf.zoomOut': 'Zoom Out',
                'pdf.zoomIn': 'Zoom In',
                'pdf.fitWidth': 'Fit to Width',
                'pdf.fitHeight': 'Fit to Height',
                'pdf.splitScreen': 'Split Screen',
                'pdf.fullScreen': 'Full Screen',
                'pdf.minimize': 'Minimize',
                'pdf.commentSizeMinus': 'Decrease Comment Size',
                'pdf.commentSizePlus': 'Increase Comment Size',
                'pdf.commentSizeAria': 'Comment Size in document pixels',
                'pdf.hlColorYellow': 'Yellow',
                'pdf.hlColorGreen': 'Green',
                'pdf.hlColorFuchsia': 'Fuchsia',
                'pdf.hlColorOrange': 'Orange',
                'pdf.hlColorBlue': 'Blue',
                'pdf.hlHeightMinus': 'Decrease Highlight Height',
                'pdf.hlHeightPlus': 'Increase Highlight Height',
                'pdf.hlHeightAria': 'Line Highlight Height in document pixels',
                'pdf.hlWidthMinus': 'Decrease Highlight Width',
                'pdf.hlWidthPlus': 'Increase Highlight Width',
                'pdf.hlWidthAria': 'Highlight Width in document pixels',
                'pdf.hlSelHeightAria': 'Highlight Height in document pixels',
                'pdf.tool.selectText': 'Select Text',
                'pdf.tool.pan': 'Pan (Hand)',
                'pdf.tool.eraser': 'Eraser',
                'pdf.tool.highlighter': 'Highlighter',
                'pdf.tool.hlText': 'Text Highlight',
                'pdf.tool.hlLine': 'Line Highlight',
                'pdf.tool.hlRect': 'Rectangle Highlight',
                'pdf.tool.hlHeight': 'Line Highlight Height',
                'pdf.tool.hlColor': 'Highlight Color',
                'pdf.tool.commentPin': 'Add Comment Pin',
                'pdf.tool.move': 'Move Object',
                'pdf.tool.resize': 'Resize Tool',
                'pdf.prevPage': 'Previous Page',
                'pdf.nextPage': 'Next Page',
                'pdf.edgeHint.prev': 'Previous page',
                'pdf.edgeHint.next': 'Next page',
                'pdf.edgeHint.tapSub': 'Tap edge',
                'pdf.options.title': 'Document',
                'pdf.options.downloadAnnotated': 'Download Annotated PDF',
                'pdf.goto.title': 'Go to Page',
                'pdf.comment.title': 'Annotation Comment',
                'pdf.comment.placeholder': 'Write your comment here...',
                'pdf.comment.save': 'Save Comment',
                'pdf.comment.defaultTitle': 'Comment',
                'pdf.defaultFileName': 'Document.pdf',
                'pdf.goto.range': 'Enter a number between 1 and {max}',
                'pdf.goto.invalid': 'Invalid page. Please enter a number between 1 and {max}',
                'pdf.error.noData': 'This PDF element contains no file data.',
                'pdf.error.pdfjsMissing': 'PDF.js library not loaded',
                'pdf.error.dataUnavailable': 'Could not retrieve PDF data from storage.',
                'pdf.error.renderFailed': 'Could not render PDF: {error}',
                'pdf.error.pdflibMissing': 'PDF-Lib library is not available. Please verify your connection.',
                'pdf.error.invalidBinary': 'Could not retrieve valid PDF binary data.',
                'pdf.error.exportFailed': 'Failed to export annotated PDF: {error}',

                // Whiteboard Canvas
                'canvas.defaultTextPlaceholder': '# New Text\nType **Markdown** or $LaTeX$ here...',
                'canvas.defaultPlainPlaceholder': 'New Text\nType here...',
                'canvas.stylusDetected': 'Stylus detected — Palm Rejection active',
                'canvas.pdfPreview': 'Preview',
                'canvas.hud.title': 'SPATIAL ENGINE',
                'canvas.hud.active': '{count} active',
                'canvas.hud.off': '· {count} off',
                'canvas.hud.items': 'Items: ',
                'canvas.hud.rendered': '{count} rendered',
                'canvas.hud.culled': '· {count} culled',
                'canvas.hud.total': '(total {count})',
                'canvas.hud.blockItemOne': 'item',
                'canvas.hud.blockItemMany': 'items',

                // Measurement Units
                'unit.px': 'Pixels',
                'unit.mm': 'Millimeters',
                'unit.cm': 'Centimeters',
                'unit.m': 'Meters',
                'unit.in': 'Inches',
                'unit.ft': 'Feet',
                'unit.yd': 'Yards',
                'unit.pt': 'Points',

                // File System
                'fs.title': 'File System',
                'fs.closeAria': 'Close File System',
                'fs.home': 'Home',
                'fs.homeRoot': 'Home (Root)',
                'fs.newFolderDefault': 'New Folder',
                'fs.copySuffix': '{name} (Copy)',
                'fs.copySuffixN': '{name} (Copy {n})',
                'fs.newPrefixWorkspace': 'New ',
                'fs.workspaceWord': 'Workspace',
                'fs.newPrefixFolder': 'New ',
                'fs.folderWord': 'Folder',
                'fs.importWord': 'Import',
                'fs.importTitle': 'Import .flux, .zip or .json',
                'fs.searchPlaceholder': 'Search...',
                'fs.clearSearchAria': 'Clear search',
                'fs.parentFolder': 'Parent Folder',
                'fs.breadcrumbAria': 'Breadcrumb',
                'fs.sortRecent': 'Sort: Recent',
                'fs.sortAlpha': 'Sort: A–Z',
                'fs.sortRecentTitle': 'Sorted by most recent (click for A–Z)',
                'fs.sortAlphaTitle': 'Sorted alphabetically (click for Recent)',
                'fs.viewListTitle': 'Switch to list view',
                'fs.viewGridTitle': 'Switch to grid view',
                'fs.justNow': 'Just now',
                'fs.minutesAgo': '{n}m ago',
                'fs.hoursAgo': '{n}h ago',
                'fs.daysAgo': '{n}d ago',
                'fs.emptySearchTitle': 'No matching items',
                'fs.emptyFolderTitle': 'This folder is empty',
                'fs.emptySearchDesc': 'Try a different search query or clear the search filter.',
                'fs.emptyFolderDesc': 'Create a new workspace, organize with folders, or import a .flux archive.',
                'fs.folderOne': '{n} folder',
                'fs.folderMany': '{n} folders',
                'fs.workspaceOne': '{n} workspace',
                'fs.workspaceMany': '{n} workspaces',
                'fs.boardOne': '{n} board',
                'fs.boardMany': '{n} boards',
                'fs.recentBadge': 'Recent',
                'fs.folderOptions': 'Folder Options',
                'fs.workspaceOptions': 'Workspace Options',
                'fs.menu.exportFlux': 'Export .flux',
                'fs.menu.updateFromFile': 'Update from file',
                'fs.menu.moveTo': 'Move to...',
                'fs.menu.copyTo': 'Copy to...',
                'fs.modal.nameDefault': 'Name',
                'fs.modal.newFolderTitle': 'New Folder',
                'fs.modal.folderPlaceholder': 'Folder name...',
                'fs.modal.newWorkspaceTitle': 'New Workspace',
                'fs.modal.workspacePlaceholder': 'Workspace name...',
                'fs.modal.renameFolderTitle': 'Rename Folder',
                'fs.modal.renameWorkspaceTitle': 'Rename Workspace',
                'fs.modal.namePlaceholder': 'Enter name...',
                'fs.modal.moveTitle': 'Move "{name}"',
                'fs.modal.copyTitle': 'Copy "{name}"',
                'fs.modal.moveToFolderTitle': 'Move to Folder',
                'fs.modal.selectDestination': 'Select destination folder:',
                'fs.modal.moveHere': 'Move Here',
                'fs.modal.copyHere': 'Copy Here',
                'fs.confirmDeleteFolderNonEmpty': 'Delete folder "{name}" and all contents inside it? This cannot be undone.',
                'fs.confirmDeleteFolderEmpty': 'Delete empty folder "{name}"?',
                'fs.confirmDeleteWorkspace': 'Delete workspace "{name}"? This cannot be undone.',
                'fs.alert.updateNameMismatch': 'The selected file does not match this workspace name.\n\nLocal workspace: "{localName}"\nSelected file: "{fileName}"',
                'fs.alert.updateReadError': 'Could not read the selected file: {error}',
                'fs.confirm.updateWorkspace': 'The selected file may be older or contains differences compared to "{name}".\n\nLocal: {localCount} elements · {localDate}\nSelected file: {incomingCount} elements · {incomingDate}\n\nDo you want to continue and replace the local workspace?',
                'fs.unknownDate': 'Unknown date',
                'fs.toast.duplicated': 'Duplicated "{name}"',
                'fs.toast.moved': 'Moved "{name}"',
                'fs.toast.copied': 'Copied "{name}"',
                'fs.toast.deleted': 'Deleted "{name}"',
                'fs.toast.updatedFromFile': 'Updated "{name}"',

                // App Alerts, Toasts, Prompts
                'app.alert.loadWorkspaceError': 'Could not load the selected workspace.',
                'app.alert.noSavedWorkspace': 'No saved workspace found.',
                'app.alert.fluxReadError': 'Error reading .flux file: {error}',
                'app.alert.noJsonInArchive': 'No JSON project file found in the archive.',
                'app.alert.archiveReadError': 'Error reading archive file: {error}',
                'app.alert.jszipMissing': 'JSZip library not loaded.',
                'app.alert.invalidProject': 'Invalid project file format.',
                'app.alert.noBoardsInProject': 'This project file contains no boards.',
                'app.toast.imported': 'Imported "{name}"',
                'app.alert.noWorkspaceExport': 'No workspace data to export.',
                'app.alert.exportError': 'An error occurred while exporting the workspace.',
                'app.alert.clipboardImgUnsupported': 'Clipboard image access is not supported by your browser. Please choose from device.',
                'app.alert.noImgInClipboard': 'No image found in clipboard.',
                'app.alert.clipboardImgError': 'Could not read image from clipboard. Make sure clipboard permission is granted.',
                'app.pastedPdfName': 'Pasted Document.pdf',
                'app.toast.pdfPasted': 'PDF pasted',
                'app.toast.textPasted': 'Text pasted',
                'app.toast.imagePasted': 'Image pasted',
                'app.toast.pasted': 'Pasted',
                'app.alert.pdfViewerInitError': 'PDF Viewer is not properly initialized. Check console.',
                'app.toast.selectToCopy': 'Select an element to copy',
                'app.toast.copiedOne': 'Element copied',
                'app.toast.copiedMany': '{count} elements copied',
                'app.toast.clipboardEmpty': 'Clipboard is empty',
                'app.alert.offlineUpdate': 'You appear to be offline. Please connect to the internet to check for updates.',
                'app.update.updatingFiles': 'Updating files...',
                'app.update.reloading': 'Reloading...',
                'app.alert.updateFailed': 'Could not complete update: {error}',
                'app.confirm.hardReset': 'Reset app? This will clear all data.',

                // Onboarding Wizard
                'onboarding.badge': 'Setup',

                // Onboarding Welcome & Complete Screens
                'onboarding.welcome.counter': 'Welcome',
                'onboarding.welcome.title': 'Welcome to Flux',
                'onboarding.welcome.subtitle': 'Your unified digital workspace for infinite whiteboards, PDFs, notes, and math. Let\'s personalize it in a few quick steps.',
                'onboarding.welcome.cta': 'Get Started',

                'onboarding.complete.counter': 'All set',
                'onboarding.complete.title': 'Welcome to Flux!',
                'onboarding.complete.subtitle': 'Everything is configured and ready to go. Enjoy your workspace—you can adjust any preference anytime in Settings.',
                'onboarding.stepOf': 'Step {current} of {total}',
                'onboarding.skip': 'Skip',
                'onboarding.next': 'Next',
                'onboarding.back': 'Back',
                'onboarding.finish': 'Start Using Flux',
                'onboarding.previewLabel': 'Live Preview',

                // Onboarding Step 1: Language
                'onboarding.lang.title': 'Choose your language',
                'onboarding.lang.subtitle': 'Pick the language Flux should use for menus, buttons, and tips. You can change this anytime in Settings.',
                'onboarding.lang.auto': 'System (Automatic)',
                'onboarding.lang.autoDesc': 'Matches your device language automatically.',
                'onboarding.lang.en': 'English',
                'onboarding.lang.enDesc': 'Use Flux in English.',
                'onboarding.lang.it': 'Italiano',
                'onboarding.lang.itDesc': 'Use Flux in Italian.',
                'onboarding.lang.previewGreeting': 'Welcome to Flux!',
                'onboarding.lang.previewNote': 'Menus, tools, and guides will appear in this language.',
                'onboarding.lang.previewBtn': 'New Workspace',

                // Onboarding Step 2: Device Type
                'onboarding.device.title': 'What device are you using?',
                'onboarding.device.subtitle': 'Flux will adjust touch and gesture defaults to best fit your device.',
                'onboarding.device.smartphone': 'Smartphone',
                'onboarding.device.smartphoneDesc': 'Compact touch screen used mainly with your fingers.',
                'onboarding.device.tablet': 'Tablet',
                'onboarding.device.tabletDesc': 'Medium or large touch screen, with or without a stylus.',
                'onboarding.device.computer': 'Computer',
                'onboarding.device.computerDesc': 'Desktop or laptop with a mouse, trackpad, and keyboard.',
                'onboarding.device.hintTouch': 'When Hold to Select is enabled, the progress ring animation is off by default.',
                'onboarding.device.hintComputer': 'When Hold to Select is enabled, the progress ring uses Fade In by default.',

                // Onboarding Step 3: Top Margin
                'onboarding.margin.title': 'Check the top of your screen',
                'onboarding.margin.subtitle': 'Some phones and tablets have a camera notch or status bar that can overlap top buttons.',
                'onboarding.margin.question': 'Is the top bar clearly visible without being covered by a notch or status bar?',
                'onboarding.margin.ok': 'Looks good (0px)',
                'onboarding.margin.okDesc': 'No extra spacing needed at the top.',
                'onboarding.margin.addSpace': 'Add top space',
                'onboarding.margin.addSpaceDesc': 'Push top buttons down so nothing overlaps.',
                'onboarding.margin.minus5': '- 5px',
                'onboarding.margin.plus5': '+ 5px',
                'onboarding.margin.heightLabel': 'Top Space',
                'onboarding.margin.applyWhen': 'Apply when screen is in',
                'onboarding.margin.portrait': 'Portrait',
                'onboarding.margin.landscape': 'Landscape',
                'onboarding.margin.both': 'Both',
                'onboarding.margin.previewTopBar': 'Top Toolbar',
                'onboarding.margin.previewStatusSafe': 'Current top offset: {px}px',
                'onboarding.margin.realBarLabel': 'Top Reference Bar — Check notch & status bar',
                'onboarding.margin.previewSafeHint': 'Keep top buttons clear of camera notch or status bar',

                // Onboarding Step 3: Appearance (Theme & UI Style)
                'onboarding.appearance.title': 'Pick your look',
                'onboarding.appearance.subtitle': 'Choose between a dark or light workspace and pick the interface style you like most.',
                'onboarding.appearance.themeLabel': 'Color Theme',
                'onboarding.appearance.styleLabel': 'Interface Style',
                'onboarding.appearance.previewTitle': 'Flux Workspace',
                'onboarding.appearance.previewSubtitle': 'Notes, sketches, and PDFs in one place',

                // Onboarding Step 4: Top Bar Layout
                'onboarding.layout.title': 'Top bar layout',
                'onboarding.layout.subtitle': 'At the top of the board, one side holds your Library (boards, scenes, PDFs, timers) & Undo/Redo, and the other side holds Home, Save & Settings.',
                'onboarding.layout.left': 'Library Left',
                'onboarding.layout.leftDesc': 'Library & Undo/Redo on the left; Home, Save & Settings on the right.',
                'onboarding.layout.right': 'Library Right',
                'onboarding.layout.rightDesc': 'Home, Save & Settings on the left; Library & Undo/Redo on the right.',
                'onboarding.layout.previewLibrary': 'Library · Undo/Redo',
                'onboarding.layout.previewActions': 'Home · Save · Settings',

                // Onboarding Step 5: Gemini Button
                'onboarding.gemini.title': 'Quick Gemini shortcut',
                'onboarding.gemini.subtitle': 'Flux can show a Gemini button in the top bar to open your AI assistant quickly whenever you need help.',
                'onboarding.gemini.show': 'Show Gemini Button',
                'onboarding.gemini.showDesc': 'Keep the Gemini shortcut visible in the top bar.',
                'onboarding.gemini.hide': 'Hide Gemini Button',
                'onboarding.gemini.hideDesc': 'Keep the top bar cleaner without the Gemini button.',
                'onboarding.gemini.previewTooltip': 'Open Gemini',
                'onboarding.gemini.previewWindowTitle': 'Gemini Companion',
                'onboarding.gemini.previewWindowBody': 'Ask AI questions side-by-side with your board',

                // Onboarding Step 6: Grid & Measurement Unit
                'onboarding.grid.title': 'Board background & units',
                'onboarding.grid.subtitle': 'Choose a background guide pattern for your canvas and the unit used to show selection dimensions.',
                'onboarding.grid.styleLabel': 'Background Grid',
                'onboarding.grid.none': 'None',
                'onboarding.grid.dots': 'Dots',
                'onboarding.grid.squares': 'Squares',
                'onboarding.grid.lines': 'Lines',
                'onboarding.grid.spacing': 'Spacing',
                'onboarding.grid.opacity': 'Opacity',
                'onboarding.grid.unit': 'Measurement Unit',
                'onboarding.grid.previewHidden': 'Grid disabled',

                // Onboarding Step 7: Selection Method
                'onboarding.selection.title': 'How do you want to select items?',
                'onboarding.selection.subtitle': 'You can either tap a dedicated Select tool in the bottom bar, or keep the bar simpler and press and hold anywhere on the board to select.',
                'onboarding.selection.toolTitle': 'Select Button in Toolbar',
                'onboarding.selection.toolDesc': 'Shows the Select arrow in the bottom bar. Tap it to pick, move, or box-select items.',
                'onboarding.selection.holdTitle': 'Hold to Select',
                'onboarding.selection.holdDesc': 'Hides the Select button for a cleaner bar. Press and hold on the board to select or drag a selection box.',
                'onboarding.selection.holdDelay': 'Hold Duration',
                'onboarding.selection.previewHintTool': 'Tap Select, then tap or drag around items.',
                'onboarding.selection.previewHintHold': 'Press & hold anywhere for {ms}ms to select.',

                // Onboarding Step 8: Drawing, Palm Rejection & Straighten
                'onboarding.drawing.title': 'Writing & straight lines',
                'onboarding.drawing.subtitle': 'Set how Flux handles your palm when using a stylus, and whether holding a pen stroke turns it into a crisp straight line.',
                'onboarding.drawing.palmLabel': 'Drawing Input & Palm Rejection',
                'onboarding.drawing.palmAuto': 'Auto (Recommended)',
                'onboarding.drawing.palmAutoDesc': 'Draw with finger or stylus; once a stylus is detected, fingers only pan and zoom.',
                'onboarding.drawing.palmStylus': 'Stylus Only',
                'onboarding.drawing.palmStylusDesc': 'Only a stylus can draw; fingers always pan and zoom the board.',
                'onboarding.drawing.palmOff': 'Finger & Stylus',
                'onboarding.drawing.palmOffDesc': 'Both fingers and stylus draw normally with no palm filtering.',
                'onboarding.drawing.straightenLabel': 'Hold to Straighten',
                'onboarding.drawing.straightenDesc': 'Pause briefly at the end of a pen stroke to snap it into a straight line.',
                'onboarding.drawing.straightenOn': 'Enabled',
                'onboarding.drawing.straightenOff': 'Disabled',
                'onboarding.drawing.previewStylusWrites': 'Stylus draws',
                'onboarding.drawing.previewFingerDraws': 'Finger draws',
                'onboarding.drawing.previewFingerPans': 'Finger pans board',
                'onboarding.drawing.previewSnapOn': 'Hold at end → snaps straight',
                'onboarding.drawing.previewSnapOff': 'Freehand stroke stays curved',

                // Onboarding: Tool-Specific Bar Position
                'onboarding.toolBarPos.title': 'Tool bar position',
                'onboarding.toolBarPos.subtitle': 'Choose where the contextual bar for each tool (pen, text, shapes, lines, images, and PDFs) appears on the board. This applies to all tool bars by default.',
                'onboarding.toolBarPos.note': 'You can still move any individual tool bar later using its Move button on the board.',
                'onboarding.toolBarPos.previewBadge': 'Tool Bar',
                'onboarding.toolBarPos.previewStatus': 'All tool bars docked at: {pos}',

                // Onboarding Step 9: Text Editor & Syntax Highlighting
                'onboarding.editor.title': 'Text notes editor',
                'onboarding.editor.subtitle': 'Choose a simple plain-text notepad or a rich Markdown & LaTeX math editor for your notes.',
                'onboarding.editor.plainTitle': 'Simple Text Editor',
                'onboarding.editor.plainDesc': 'Clean, distraction-free typing with no formatting symbols.',
                'onboarding.editor.markdownTitle': 'Markdown + LaTeX Editor',
                'onboarding.editor.markdownDesc': 'Supports headings, bold, lists, tables, links, and math formulas.',
                'onboarding.editor.syntaxLabel': 'Syntax Highlighting',
                'onboarding.editor.syntaxDesc': 'Colors Markdown headings, bold text, and formulas while you type.',
                'onboarding.editor.previewSamplePlain': 'Meeting notes\nRemember to review chapter 3.',
                'onboarding.editor.previewSampleMarkdown': '# Study Notes\nKey **formula**: $E = mc^2$',
                'onboarding.editor.previewCodeLabel': 'Editor',
                'onboarding.editor.previewResultLabel': 'On Board',

                // Onboarding Step 10: PDF Toolbar Position
                'onboarding.pdf.title': 'PDF viewer toolbar',
                'onboarding.pdf.subtitle': 'When you open a PDF document, where would you like its highlight and comment toolbar to sit?',
                'onboarding.pdf.bottom': 'Bottom',
                'onboarding.pdf.bottomDesc': 'Docked near the bottom edge, easy to reach with your thumb.',
                'onboarding.pdf.top': 'Top',
                'onboarding.pdf.topDesc': 'Docked near the top edge, keeping the bottom completely clear.',
                'onboarding.pdf.previewDoc': 'Lecture Notes.pdf',
                'onboarding.pdf.previewBadgeBottom': 'Toolbar at bottom',
                'onboarding.pdf.previewBadgeTop': 'Toolbar at top'
            },

            it: {
                // Common
                'common.cancel': 'Annulla',
                'common.save': 'Salva',
                'common.create': 'Crea',
                'common.rename': 'Rinomina',
                'common.delete': 'Elimina',
                'common.duplicate': 'Duplica',
                'common.open': 'Apri',
                'common.close': 'Chiudi',
                'common.apply': 'Applica',
                'common.confirm': 'Conferma',
                'common.later': 'Più tardi',
                'common.back': 'Indietro',
                'common.go': 'Vai',
                'common.on': 'Attivo',
                'common.off': 'Disattivato',
                'common.auto': 'Auto',
                'common.system': 'Sistema',
                'common.mixed': 'Misto',
                'common.empty': 'Vuoto',
                'common.color': 'Colore',
                'common.size': 'Dim.',
                'common.height': 'Altezza',
                'common.thickness': 'Spessore',
                'common.widthShort': 'L',
                'common.heightShort': 'A',
                'common.opacity': 'Opacità',
                'common.untitledProject': 'Progetto senza titolo',
                'common.initialBoard': 'Lavagna iniziale',
                'common.boardN': 'Lavagna {n}',

                // Top Navigation
                'nav.home': 'Home',
                'nav.gemini': 'Gemini',
                'nav.geminiTitle': 'Apri Gemini Companion',
                'nav.exportFlux': 'Esporta .flux',
                'nav.settings': 'Impostazioni',
                'nav.toggleNav': 'Mostra/nascondi menu',
                'nav.menu': 'Menu',
                'nav.library': 'Libreria',
                'nav.undo': 'Annulla',
                'nav.redo': 'Ripeti',

                // Home Screen
                'home.subtitle': 'Workspace digitale',
                'home.continue': 'Continua',
                'home.continueNamed': 'Continua: {name}',
                'home.newWorkspace': 'Nuovo Workspace',
                'home.fileSystem': 'File System',

                // Library Popup
                'library.title': 'Libreria',
                'library.tabBoards': 'Lavagne',
                'library.tabScenes': 'Scene',
                'library.tabDocuments': 'Documenti',
                'library.tabTimers': 'Timer',
                'library.boards': 'Lavagne',
                'library.scenes': 'Scene',
                'library.documents': 'Documenti',
                'library.timers': 'Timer',
                'library.emptyScenes': 'Nessuna scena salvata in questa lavagna',
                'library.emptyDocuments': 'Nessun PDF in questa lavagna',
                'library.emptyTimers': 'Nessun timer attivo',
                'library.newBoard': 'Nuova Lavagna',
                'library.newScene': 'Nuova Scena',
                'library.newTimer': 'Nuovo Timer',
                'library.updateSceneTitle': 'Aggiorna alla vista attuale',
                'library.backgroundAudio': 'Audio in background',
                'library.backgroundAudioTitle': 'Mantiene i timer attivi e la suoneria in background su iOS/iPadOS',
                'library.promptRenameBoard': 'Rinomina lavagna',
                'library.confirmDeleteBoard': 'Vuoi davvero eliminare "{name}"?',
                'library.confirmDeleteLastBoard': '"{boardName}" è l\'ultima lavagna in "{projectName}". Eliminandola verrà eliminato questo workspace. Continuare?',
                'library.boardOptions': 'Opzioni lavagna',
                'library.boardGridLabel': 'Tipo di griglia',
                'library.boardGridDefault': 'Predefinita (Impostazioni)',
                'library.boardGridNone': 'Nessuna',
                'library.promptNewScene': 'Salva sezione attuale come scena',
                'library.defaultSceneName': 'Scena {n}',
                'library.toastSceneSaved': 'Scena "{name}" salvata',
                'library.toastSceneUpdated': 'Scena "{name}" aggiornata',
                'library.promptRenameScene': 'Rinomina scena',
                'library.confirmDeleteScene': 'Vuoi davvero eliminare la scena "{name}"?',

                // Timers
                'timers.newTitle': 'Nuovo Timer',
                'timers.labelPlaceholder': 'Etichetta timer (es. Studio)',
                'timers.hours': 'Ore',
                'timers.minutes': 'Min',
                'timers.seconds': 'Sec',
                'timers.startTimer': 'Avvia Timer',
                'timers.completeTitle': 'Timer terminato',
                'timers.timesUp': 'Tempo scaduto',
                'timers.addMinuteTitle': 'Aggiungi 1 minuto',
                'timers.stop': 'Ferma',
                'timers.stopAlarm': 'Ferma sveglia',
                'timers.pause': 'Pausa',
                'timers.start': 'Avvia',
                'timers.reset': 'Ripristina',
                'timers.singleTitle': 'Timer',
                'timers.defaultName': 'Timer {n}',
                'timers.presetName': 'Timer {mins}m',
                'timers.invalidDuration': 'Imposta una durata maggiore di 0s',
                'timers.promptRename': 'Rinomina timer',
                'timers.manyCompleteTitle': '{count} timer terminati',
                'timers.durationFinished': '{duration} completato',
                'timers.manyFinished': '{count} timer terminati',
                'timers.notifTitle': 'Timer Flux',
                'timers.notifBody': '{label} — Tempo scaduto!',
                'timers.mediaDone': '{name} — Terminato!',
                'timers.mediaArtist': 'Timer Flux Workspace',
                'timers.emptyList': 'Nessun timer. Tocca un preset o + Nuovo Timer.',

                // Main Toolbar
                'toolbar.select': 'Seleziona',
                'toolbar.pan': 'Sposta vista',
                'toolbar.pen': 'Penna',
                'toolbar.line': 'Linea',
                'toolbar.shapes': 'Forme',
                'toolbar.text': 'Testo',
                'toolbar.image': 'Immagine',
                'toolbar.attachment': 'Allegato',
                'toolbar.copy': 'Copia selezionati (Ctrl/Cmd + C)',
                'toolbar.paste': 'Incolla (Ctrl/Cmd + V)',

                // Contextual Edit Bar
                'edit.color': 'Colore',
                'edit.borderColor': 'Colore bordo',
                'edit.highlightColor': 'Colore evidenziazione',
                'edit.highlighterColor': 'Colore evidenziatore',
                'edit.fillColor': 'Colore riempimento',
                'edit.editText': 'Modifica testo',
                'edit.decreaseSize': 'Riduci dimensione',
                'edit.increaseSize': 'Aumenta dimensione',
                'edit.alignLeft': 'Allinea a sinistra',
                'edit.alignCenter': 'Allinea al centro',
                'edit.alignRight': 'Allinea a destra',
                'edit.changeThickness': 'Cambia spessore',
                'edit.changeHeight': 'Cambia altezza',
                'edit.penType': 'Tipo di penna',
                'edit.penTypePen': 'Tipo di penna: Penna',
                'edit.penTypeHighlighter': 'Tipo di penna: Evidenziatore',
                'edit.solid': 'Continua',
                'edit.dashed': 'Tratteggiata',
                'edit.dotted': 'Punteggiata',
                'edit.hlText': 'Evidenziazione testo',
                'edit.hlLine': 'Evidenziazione riga orizzontale',
                'edit.hlRect': 'Evidenziazione rettangolo',
                'edit.eraser': 'Gomma tratti (Tocca o trascina sui tratti per cancellare)',
                'edit.eraserActivePen': 'Gomma attiva (Tocca per tornare alla Penna)',
                'edit.eraserActiveHighlighter': 'Gomma attiva (Tocca per tornare all\'Evidenziatore)',
                'edit.arrowStart': 'Freccia iniziale',
                'edit.arrowEnd': 'Freccia finale',
                'edit.snapAngle': 'Aggancio 45° / Ortogonale (Orizzontale, Verticale, Diagonale)',
                'edit.snapEndpoints': 'Aggancio magnetico estremità (Aggancia ad altre linee)',
                'edit.lock': 'Blocca',
                'edit.unlock': 'Sblocca',
                'edit.moveToolbar': 'Sposta barra',

                // Modals: Color, Stroke, Shapes, Image, Pen Type, Position
                'modal.color.title': 'Colore',
                'modal.color.white': 'Bianco',
                'modal.color.black': 'Nero',
                'modal.color.empty': 'Vuoto',
                'modal.color.pagesAria': 'Pagine colori',
                'modal.color.swatches': 'Tavolozza',
                'modal.color.spectrum': 'Spettro personalizzato',
                'modal.color.hexAria': 'Colore esadecimale',
                'modal.color.coralRed': 'Rosso corallo',
                'modal.color.crimson': 'Cremisi',
                'modal.color.orange': 'Arancione',
                'modal.color.amber': 'Ambra',
                'modal.color.yellow': 'Giallo',
                'modal.color.lime': 'Lime',
                'modal.color.emerald': 'Smeraldo',
                'modal.color.teal': 'Verde acqua',
                'modal.color.cyan': 'Ciano',
                'modal.color.skyBlue': 'Blu cielo',
                'modal.color.royalBlue': 'Blu reale',
                'modal.color.indigo': 'Indaco',
                'modal.color.lavender': 'Lavanda',
                'modal.color.violet': 'Viola',
                'modal.color.pink': 'Rosa',
                'modal.color.rose': 'Rosa intenso',
                'modal.color.silverGray': 'Grigio argento',
                'modal.color.slateGray': 'Grigio ardesia',

                'modal.shapes.title': 'Aggiungi forma',
                'modal.shapes.rect': 'Rettangolo',
                'modal.shapes.circle': 'Cerchio',
                'modal.shapes.triangle': 'Triangolo',
                'modal.shapes.diamond': 'Rombo',
                'modal.shapes.hexagon': 'Esagono',
                'modal.shapes.star': 'Stella',

                'modal.image.title': 'Aggiungi immagine',
                'modal.image.clipboard': 'Incolla dagli appunti',
                'modal.image.file': 'Scegli dal dispositivo',

                'modal.penType.title': 'Tipo di penna',
                'modal.penType.pen': 'Penna',
                'modal.penType.highlighter': 'Evidenziatore',

                'modal.toolbarPos.title': 'Posizione barra',
                'modal.toolbarPos.top': 'In alto',
                'modal.toolbarPos.bottom': 'In basso',
                'modal.toolbarPos.left': 'A sinistra',
                'modal.toolbarPos.right': 'A destra',
                'modal.toolbarPos.moveTop': 'Sposta in alto',
                'modal.toolbarPos.moveBottom': 'Sposta in basso',
                'modal.toolbarPos.moveLeft': 'Sposta a sinistra',
                'modal.toolbarPos.moveRight': 'Sposta a destra',

                // Modals: Update & External Link
                'modal.update.title': 'Aggiornamento disponibile',
                'modal.update.desc': 'È disponibile una nuova versione di Flux. Aggiorna ora per ottenere le ultime funzionalità e miglioramenti delle prestazioni. Le tue note e lavagne verranno preservate.',
                'modal.update.now': 'Aggiorna ora',
                'modal.update.updating': 'Aggiornamento...',

                'modal.link.title': 'Apri link',
                'modal.link.desc': 'Vuoi aprire questa pagina esterna?',
                'modal.link.openPage': 'Apri pagina',

                // Editors
                'editor.textTitle': 'Editor di testo',
                'editor.markdownTitle': 'Editor Markdown',
                'editor.optionsTooltip': 'Opzioni editor',
                'editor.headingsIndex': 'Indice titoli',
                'editor.headingsTitle': 'Titoli',
                'editor.splitScreen': 'Schermo diviso',
                'editor.fullScreen': 'Schermo intero',
                'editor.saveAndClose': 'Salva e chiudi',
                'editor.saveAndCloseAria': 'Salva e chiudi',
                'editor.plainPlaceholder': 'Nuovo testo\nScrivi qui...',
                'editor.mdPlaceholder': '# Nuovo testo\nScrivi **Markdown** o $LaTeX$ qui...',
                'editor.coverTopbar': 'Copri barra superiore',
                'editor.coverTopbarAria': 'Copri barra superiore della lavagna',
                'editor.noHeadings': 'Nessun titolo (H1–H3) trovato',

                // Split Screen
                'split.switchHalf': 'Cambia metà',
                'split.switchRight': 'Sposta nella metà destra',
                'split.switchLeft': 'Sposta nella metà sinistra',
                'split.switchBottom': 'Sposta nella metà inferiore',
                'split.switchTop': 'Sposta nella metà superiore',

                'editor.md.bold': 'Grassetto (Ctrl/Cmd + B)',
                'editor.md.italic': 'Corsivo (Ctrl/Cmd + I)',
                'editor.md.underline': 'Sottolineato (Ctrl/Cmd + U)',
                'editor.md.strike': 'Barrato',
                'editor.md.h1': 'Titolo 1',
                'editor.md.h2': 'Titolo 2',
                'editor.md.h3': 'Titolo 3',
                'editor.md.list': 'Elenco puntato',
                'editor.md.orderedList': 'Elenco numerato',
                'editor.md.task': 'Lista attività',
                'editor.md.outdent': 'Riduci rientro',
                'editor.md.indent': 'Aumenta rientro',
                'editor.md.mathInline': 'Formula in linea ($...$)',
                'editor.md.mathBlock': 'Formula in blocco ($$...$$)',
                'editor.md.backslash': 'Barra rovesciata (\\)',
                'editor.md.quote': 'Citazione',
                'editor.md.inlineCode': 'Codice in linea',
                'editor.md.code': 'Blocco di codice',
                'editor.md.table': 'Tabella',
                'editor.md.link': 'Link',
                'editor.md.hr': 'Separatore orizzontale',

                'editor.latex.title': 'Editor equazioni LaTeX',
                'editor.latex.placeholder': 'Scrivi equazione LaTeX...',
                'editor.latex.openBrace': 'Graffa aperta',
                'editor.latex.closeBrace': 'Graffa chiusa',
                'editor.latex.parens': 'Parentesi tonde',
                'editor.latex.brackets': 'Parentesi quadre',
                'editor.latex.abs': 'Valore assoluto',
                'editor.latex.norm': 'Norma',
                'editor.latex.frac': 'Frazione',
                'editor.latex.sqrt': 'Radice quadrata',
                'editor.latex.nthRoot': 'Radice n-esima',
                'editor.latex.power': 'Potenza',
                'editor.latex.subscript': 'Pedice',
                'editor.latex.matrix': 'Matrice 2x2',
                'editor.latex.cases': 'Sistema / Casi',
                'editor.latex.aligned': 'Sistema allineato',
                'editor.latex.integral': 'Integrale definito',
                'editor.latex.sum': 'Sommatoria',
                'editor.latex.prod': 'Produttoria',
                'editor.latex.lim': 'Limite',
                'editor.latex.pdv': 'Derivata parziale',
                'editor.latex.partial': 'Parziale',
                'editor.latex.nabla': 'Nabla / Gradiente',
                'editor.latex.reals': 'Numeri reali',
                'editor.latex.naturals': 'Numeri naturali',
                'editor.latex.integers': 'Numeri interi',
                'editor.latex.complex': 'Numeri complessi',
                'editor.latex.vec': 'Vettore',
                'editor.latex.mathbf': 'Grassetto matematico',
                'editor.latex.textMode': 'Modalità testo',
                'editor.latex.infty': 'Infinito',
                'editor.latex.pm': 'Più o meno',
                'editor.latex.times': 'Per',
                'editor.latex.cdot': 'Prodotto scalare',
                'editor.latex.equals': 'Uguale',
                'editor.latex.neq': 'Diverso',
                'editor.latex.approx': 'Circa uguale',
                'editor.latex.le': 'Minore o uguale',
                'editor.latex.ge': 'Maggiore o uguale',
                'editor.latex.in': 'Appartiene a',
                'editor.latex.to': 'Freccia destra',
                'editor.latex.implies': 'Implica',
                'editor.latex.pi': 'Pi greco',
                'editor.latex.alpha': 'Alfa',
                'editor.latex.beta': 'Beta',
                'editor.latex.gamma': 'Gamma',
                'editor.latex.theta': 'Teta',
                'editor.latex.lambda': 'Lambda',
                'editor.latex.sigma': 'Sigma',
                'editor.latex.delta': 'Delta',

                // Settings
                'settings.title': 'Impostazioni',
                'settings.backAria': 'Torna alle impostazioni',
                'settings.cat.appearance.title': 'Aspetto',
                'settings.cat.appearance.desc': 'Tema, lingua, margine superiore, barra superiore, pulsante Gemini',
                'settings.cat.ui-style.title': 'Stile UI',
                'settings.cat.board.title': 'Lavagna',
                'settings.cat.board.desc': 'Griglia, gesti prolungati e unità di misura',
                'settings.cat.editor.title': 'Editor',
                'settings.cat.editor.desc': 'Editor Markdown, evidenziazione sintassi e palm rejection',
                'settings.cat.pdf.title': 'Visualizzatore PDF',
                'settings.cat.pdf.desc': 'Timeout frecce di navigazione e posizione barra',
                'settings.cat.performance.title': 'Prestazioni',
                'settings.cat.performance.desc': 'Blocchi spaziali e ottimizzazione zoom',
                'settings.cat.shortcuts.title': 'Scorciatoie da tastiera',
                'settings.cat.shortcuts.desc': 'Strumenti, navigazione e tasti visualizzatore',
                'settings.cat.updates.title': 'Aggiornamenti e versione',
                'settings.cat.updates.desc': 'Verifica aggiornamenti senza perdere dati',
                'settings.cat.system.title': 'Sistema',
                'settings.cat.system.desc': 'Ripristina cache e dati locali',

                // Settings -> Appearance
                'settings.appearance.theme': 'Tema',
                'settings.appearance.themeDark': 'Scuro',
                'settings.appearance.themeLight': 'Chiaro',
                'settings.appearance.themeSystem': 'Sistema',
                'settings.appearance.language': 'Lingua',
                'settings.appearance.langSystem': 'Sistema',
                'settings.appearance.langEn': 'English',
                'settings.appearance.langIt': 'Italiano',
                'settings.appearance.uiStyle': 'Stile UI',
                'settings.appearance.uiStyleDesc': 'Scegli lo stile visivo di Flux. Ogni stile si adatta automaticamente alle modalità Scuro, Chiaro e Sistema.',
                'settings.appearance.topMargin': 'Margine superiore interfaccia',
                'settings.appearance.activeWhen': 'Attivo in',
                'settings.appearance.portrait': 'Verticale',
                'settings.appearance.landscape': 'Orizzontale',
                'settings.appearance.both': 'Entrambi',
                'settings.appearance.marginHeight': 'Altezza margine',
                'settings.appearance.topMarginDesc': 'Aggiunge uno spazio personalizzabile in alto per evitare notch e barre di stato. Potrebbe essere necessario su iOS 27+ e iPadOS 26+.',
                'settings.appearance.topBarLayout': 'Disposizione barra superiore',
                'settings.appearance.libLeft': 'Libreria a sinistra',
                'settings.appearance.libRight': 'Libreria a destra',
                'settings.appearance.topBarLayoutDesc': 'Scegli se Libreria e Annulla/Ripeti appaiono a sinistra e Home/Salva/Impostazioni a destra, oppure invertiti.',
                'settings.appearance.showGemini': 'Mostra pulsante Gemini',
                'settings.appearance.showGeminiDesc': 'Mostra il pulsante di avvio rapido di Gemini nella barra di navigazione superiore.',

                // UI Presets
                'preset.default.label': 'Flux Glass',
                'preset.default.desc': 'Interfaccia traslucida effetto vetro predefinita',
                'preset.sharp.label': 'Minimal Crisp',
                'preset.sharp.desc': 'Superfici pulite e piatte con angoli netti e linee sottili',
                'preset.compact.label': 'Compact Pro',
                'preset.compact.desc': 'Barre e controlli compatti ad alta densità',
                'preset.orange.label': 'Flux Orange',
                'preset.orange.desc': 'Spazio di lavoro chiaro o scuro con accenti arancioni caldi',

                // Settings -> Board
                'settings.board.showGrid': 'Mostra griglia di sfondo',
                'settings.board.gridType': 'Tipo di griglia',
                'settings.board.gridDots': 'Punti',
                'settings.board.gridSquares': 'Quadretti',
                'settings.board.gridLines': 'Righe',
                'settings.board.dotSpacing': 'Spaziatura punti',
                'settings.board.dotSpacingDesc': 'Regola la distanza tra ciascun punto sulla lavagna.',
                'settings.board.dotVisibility': 'Visibilità punti',
                'settings.board.squareSize': 'Dimensione quadretti',
                'settings.board.squareSizeDesc': 'Regola la larghezza e l\'altezza di ogni cella quadrata.',
                'settings.board.squareVisibility': 'Visibilità quadretti',
                'settings.board.lineSpacing': 'Spaziatura righe',
                'settings.board.lineSpacingDesc': 'Regola lo spazio verticale tra le righe orizzontali.',
                'settings.board.lineVisibility': 'Visibilità righe',
                'settings.board.gridOpacityDesc': 'Regola l\'opacità dello stile di griglia selezionato.',
                'settings.board.unit': 'Unità di misura',
                'settings.board.unitDesc': 'Unità usata per mostrare larghezza e altezza del rettangolo di selezione (standard 96 DPI).',
                'settings.board.unitName.px': 'Pixel',
                'settings.board.unitName.mm': 'Millimetri',
                'settings.board.unitName.cm': 'Centimetri',
                'settings.board.unitName.m': 'Metri',
                'settings.board.unitName.in': 'Pollici',
                'settings.board.unitName.ft': 'Piedi',
                'settings.board.unitName.yd': 'Iarde',
                'settings.board.unitName.pt': 'Punti',
                'settings.board.holdSelect': 'Tieni premuto per selezionare',
                'settings.board.holdSelectDesc': 'Rimuove lo strumento Seleziona dalla barra. Tieni premuto sulla lavagna per selezionare singoli elementi o un\'area.',
                'settings.board.holdDuration': 'Durata pressione',
                'settings.board.progressRing': 'Anello di avanzamento',
                'settings.board.lpFade': 'Dissolvenza',
                'settings.board.lpInstant': 'Istantaneo',
                'settings.board.lpDesc': 'Scegli se l\'indicatore circolare di pressione è nascosto, appare in dissolvenza o immediatamente.',
                'settings.board.holdStraighten': 'Tieni fermo per raddrizzare',
                'settings.board.holdStraightenDesc': 'Tieni fermo alla fine di un tratto a penna per trasformarlo automaticamente in una linea retta.',
                'settings.board.rememberColors': 'Ricorda ultimo colore per elemento',
                'settings.board.rememberColorsDesc': 'Se attivo, nuove linee, forme (bordo e riempimento), testo, formule e schede PDF useranno l\'ultimo colore applicato a quel tipo di elemento.',

                // Settings -> Editor
                'settings.editor.markdown': 'Editor Markdown',
                'settings.editor.markdownDesc': 'Abilita la formattazione Markdown e LaTeX in linea nell\'editor di testo. Se disabilitato, viene usato un editor di testo semplice.',
                'settings.editor.syntax': 'Evidenziazione sintassi',
                'settings.editor.syntaxDesc': 'Colora titoli, grassetto, corsivo, sottolineato e formule all\'interno dell\'editor Markdown.',
                'settings.editor.palm': 'Palm Rejection (Scrittura a mano)',
                'settings.editor.palmStylus': 'Solo pennino',
                'settings.editor.palmDesc': 'In modalità Auto, una volta rilevato Apple Pencil o uno stilo, il palmo non disegnerà tratti mentre lo scorrimento a 1 dito e lo zoom a 2 dita restano attivi tra un tratto e l\'altro.',

                // Settings -> PDF Viewer
                'settings.pdf.navMode': 'Navigazione pagine',
                'settings.pdf.navModeArrows': 'Frecce',
                'settings.pdf.navModeEdges': 'Tocca bordi',
                'settings.pdf.navModeDesc': 'Scegli tra le frecce flottanti o il tocco sui bordi sinistro e destro della finestra PDF per cambiare pagina.',
                'settings.pdf.edgeWidth': 'Larghezza zona bordo',
                'settings.pdf.edgeWidthDesc': 'Larghezza delle zone sui bordi sinistro e destro sensibili al tocco per cambiare pagina (fino al 35% della finestra).',
                'settings.pdf.navTimeout': 'Timeout frecce di navigazione',
                'settings.pdf.alwaysVisible': 'Sempre visibili',
                'settings.pdf.navTimeoutDesc': 'Secondi prima che le frecce pagina precedente/successiva scompaiano nel visualizzatore PDF. Imposta 0s per mantenerle sempre visibili.',
                'settings.pdf.toolbarPos': 'Posizione barra strumenti',
                'settings.pdf.toolbarPosDesc': 'Scegli se la barra degli strumenti del visualizzatore PDF è ancorata in basso o in alto.',

                // Settings -> Performance
                'settings.perf.activeBlocks': 'Mostra blocchi attivi',
                'settings.perf.lod': 'Ottimizzazione zoom',
                'settings.perf.lodDesc': 'Semplifica testo e documenti quando si riduce lo zoom per migliorare le prestazioni.',

                // Settings -> Shortcuts
                'settings.shortcuts.general': 'Generali',
                'settings.shortcuts.saveProject': 'Salva progetto',
                'settings.shortcuts.toggleLibrary': 'Apri/chiudi Libreria (Lavagne e Scene)',
                'settings.shortcuts.undo': 'Annulla',
                'settings.shortcuts.redo': 'Ripeti',
                'settings.shortcuts.tools': 'Strumenti',
                'settings.shortcuts.selectTool': 'Strumento Seleziona',
                'settings.shortcuts.panTool': 'Strumento Sposta',
                'settings.shortcuts.penTool': 'Strumento Penna',
                'settings.shortcuts.lineTool': 'Strumento Linea',
                'settings.shortcuts.shapes': 'Forme',
                'settings.shortcuts.textNote': 'Nota di testo',
                'settings.shortcuts.latexFormula': 'Formula LaTeX',
                'settings.shortcuts.insertImage': 'Inserisci immagine',
                'settings.shortcuts.canvasSelection': 'Lavagna e Selezione',
                'settings.shortcuts.duplicateSelected': 'Duplica selezionati',
                'settings.shortcuts.lockUnlock': 'Blocca / Sblocca selezionati',
                'settings.shortcuts.deleteSelected': 'Elimina selezionati',
                'settings.shortcuts.panCanvas': 'Sposta lavagna',
                'settings.shortcuts.zoomCanvas': 'Zoom lavagna',
                'settings.shortcuts.editTextFormula': 'Modifica testo / formula',
                'settings.shortcuts.deselectCancel': 'Deseleziona / Annulla',
                'settings.shortcuts.editorsComments': 'Editor e Commenti',
                'settings.shortcuts.saveCloseEditor': 'Salva e chiudi editor',
                'settings.shortcuts.indent4': 'Rientro (4 spazi)',
                'settings.shortcuts.pdfViewer': 'Visualizzatore PDF',
                'settings.shortcuts.minimizeRestore': 'Riduci a icona / Ripristina',
                'settings.shortcuts.nextPrevPage': 'Pagina successiva / precedente',
                'settings.shortcuts.deleteAnnotation': 'Elimina annotazione',
                'settings.shortcuts.closeViewer': 'Chiudi visualizzatore',
                'settings.shortcuts.keySpace': 'Spazio',
                'settings.shortcuts.keyDrag': 'Trascina',
                'settings.shortcuts.keyScroll': 'Rotella',
                'settings.shortcuts.keyDoubleClick': 'Doppio clic',

                // Settings -> Updates & System
                'settings.updates.desc': 'Scarica l\'ultima versione di Flux dalla rete senza perdere note, lavagne o impostazioni.',
                'settings.updates.btn': 'Aggiorna app (Mantieni dati)',
                'settings.system.desc': 'Forza il ripristino e cancella tutte le cache locali e le lavagne salvate.',
                'settings.system.btn': '⚠️ Ripristina app e aggiorna',

                // PDF Viewer UI (index.html)
                'pdf.docOptionsTitle': 'Opzioni documento',
                'pdf.searchTitle': 'Cerca nel PDF',
                'pdf.searchPlaceholder': 'Cerca nel PDF...',
                'pdf.searchPrev': 'Risultato precedente',
                'pdf.searchNext': 'Risultato successivo',
                'pdf.searchClose': 'Chiudi ricerca',
                'pdf.zoomTitle': 'Zoom',
                'pdf.zoomOut': 'Riduci zoom',
                'pdf.zoomIn': 'Aumenta zoom',
                'pdf.fitWidth': 'Adatta alla larghezza',
                'pdf.fitHeight': 'Adatta all\'altezza',
                'pdf.splitScreen': 'Schermo diviso',
                'pdf.fullScreen': 'Schermo intero',
                'pdf.minimize': 'Riduci a icona',
                'pdf.commentSizeMinus': 'Riduci dimensione commento',
                'pdf.commentSizePlus': 'Aumenta dimensione commento',
                'pdf.commentSizeAria': 'Dimensione commento in pixel del documento',
                'pdf.hlColorYellow': 'Giallo',
                'pdf.hlColorGreen': 'Verde',
                'pdf.hlColorFuchsia': 'Fucsia',
                'pdf.hlColorOrange': 'Arancione',
                'pdf.hlColorBlue': 'Azzurro',
                'pdf.hlHeightMinus': 'Riduci altezza evidenziazione',
                'pdf.hlHeightPlus': 'Aumenta altezza evidenziazione',
                'pdf.hlHeightAria': 'Altezza evidenziazione riga in pixel del documento',
                'pdf.hlWidthMinus': 'Riduci larghezza evidenziazione',
                'pdf.hlWidthPlus': 'Aumenta larghezza evidenziazione',
                'pdf.hlWidthAria': 'Larghezza evidenziazione in pixel del documento',
                'pdf.hlSelHeightAria': 'Altezza evidenziazione in pixel del documento',
                'pdf.tool.selectText': 'Seleziona testo',
                'pdf.tool.pan': 'Sposta (Mano)',
                'pdf.tool.eraser': 'Gomma',
                'pdf.tool.highlighter': 'Evidenziatore',
                'pdf.tool.hlText': 'Evidenziazione testo',
                'pdf.tool.hlLine': 'Evidenziazione riga',
                'pdf.tool.hlRect': 'Evidenziazione rettangolo',
                'pdf.tool.hlHeight': 'Altezza evidenziazione riga',
                'pdf.tool.hlColor': 'Colore evidenziazione',
                'pdf.tool.commentPin': 'Aggiungi commento',
                'pdf.tool.move': 'Sposta oggetto',
                'pdf.tool.resize': 'Ridimensiona',
                'pdf.prevPage': 'Pagina precedente',
                'pdf.nextPage': 'Pagina successiva',
                'pdf.edgeHint.prev': 'Pagina prec.',
                'pdf.edgeHint.next': 'Pagina succ.',
                'pdf.edgeHint.tapSub': 'Tocca il bordo',
                'pdf.options.title': 'Documento',
                'pdf.options.downloadAnnotated': 'Scarica PDF annotato',
                'pdf.goto.title': 'Vai alla pagina',
                'pdf.comment.title': 'Commento annotazione',
                'pdf.comment.placeholder': 'Scrivi qui il tuo commento...',
                'pdf.comment.save': 'Salva commento',
                'pdf.comment.defaultTitle': 'Commento',
                'pdf.defaultFileName': 'Documento.pdf',
                'pdf.goto.range': 'Inserisci un numero tra 1 e {max}',
                'pdf.goto.invalid': 'Pagina non valida. Inserisci un numero tra 1 e {max}',
                'pdf.error.noData': 'Questo elemento PDF non contiene dati del file.',
                'pdf.error.pdfjsMissing': 'Libreria PDF.js non caricata',
                'pdf.error.dataUnavailable': 'Impossibile recuperare i dati del PDF dallo spazio di archiviazione.',
                'pdf.error.renderFailed': 'Impossibile visualizzare il PDF: {error}',
                'pdf.error.pdflibMissing': 'Libreria PDF-Lib non disponibile. Verifica la connessione.',
                'pdf.error.invalidBinary': 'Impossibile recuperare dati binari PDF validi.',
                'pdf.error.exportFailed': 'Esportazione del PDF annotato non riuscita: {error}',

                // Whiteboard Canvas
                'canvas.defaultTextPlaceholder': '# Nuovo testo\nScrivi **Markdown** o $LaTeX$ qui...',
                'canvas.defaultPlainPlaceholder': 'Nuovo testo\nScrivi qui...',
                'canvas.stylusDetected': 'Pennino rilevato — Palm Rejection attivo',
                'canvas.pdfPreview': 'Anteprima',
                'canvas.hud.title': 'MOTORE SPAZIALE',
                'canvas.hud.active': '{count} attivi',
                'canvas.hud.off': '· {count} inattivi',
                'canvas.hud.items': 'Elementi: ',
                'canvas.hud.rendered': '{count} renderizzati',
                'canvas.hud.culled': '· {count} esclusi',
                'canvas.hud.total': '(totale {count})',
                'canvas.hud.blockItemOne': 'elemento',
                'canvas.hud.blockItemMany': 'elementi',

                // Measurement Units
                'unit.px': 'Pixel',
                'unit.mm': 'Millimetri',
                'unit.cm': 'Centimetri',
                'unit.m': 'Metri',
                'unit.in': 'Pollici',
                'unit.ft': 'Piedi',
                'unit.yd': 'Iarde',
                'unit.pt': 'Punti',

                // File System
                'fs.title': 'File System',
                'fs.closeAria': 'Chiudi File System',
                'fs.home': 'Home',
                'fs.homeRoot': 'Home (Principale)',
                'fs.newFolderDefault': 'Nuova Cartella',
                'fs.copySuffix': '{name} (Copia)',
                'fs.copySuffixN': '{name} (Copia {n})',
                'fs.newPrefixWorkspace': 'Nuovo ',
                'fs.workspaceWord': 'Workspace',
                'fs.newPrefixFolder': 'Nuova ',
                'fs.folderWord': 'Cartella',
                'fs.importWord': 'Importa',
                'fs.importTitle': 'Importa .flux, .zip o .json',
                'fs.searchPlaceholder': 'Cerca...',
                'fs.clearSearchAria': 'Cancella ricerca',
                'fs.parentFolder': 'Cartella superiore',
                'fs.breadcrumbAria': 'Percorso',
                'fs.sortRecent': 'Ordine: Recenti',
                'fs.sortAlpha': 'Ordine: A–Z',
                'fs.sortRecentTitle': 'Ordinati per più recenti (clicca per A–Z)',
                'fs.sortAlphaTitle': 'Ordinati alfabeticamente (clicca per Recenti)',
                'fs.viewListTitle': 'Passa alla vista elenco',
                'fs.viewGridTitle': 'Passa alla vista griglia',
                'fs.justNow': 'Adesso',
                'fs.minutesAgo': '{n}m fa',
                'fs.hoursAgo': '{n}h fa',
                'fs.daysAgo': '{n}g fa',
                'fs.emptySearchTitle': 'Nessun elemento trovato',
                'fs.emptyFolderTitle': 'Questa cartella è vuota',
                'fs.emptySearchDesc': 'Prova con un altro termine o cancella il filtro di ricerca.',
                'fs.emptyFolderDesc': 'Crea un nuovo workspace, organizza con le cartelle o importa un archivio .flux.',
                'fs.folderOne': '{n} cartella',
                'fs.folderMany': '{n} cartelle',
                'fs.workspaceOne': '{n} workspace',
                'fs.workspaceMany': '{n} workspace',
                'fs.boardOne': '{n} lavagna',
                'fs.boardMany': '{n} lavagne',
                'fs.recentBadge': 'Recente',
                'fs.folderOptions': 'Opzioni cartella',
                'fs.workspaceOptions': 'Opzioni workspace',
                'fs.menu.exportFlux': 'Esporta .flux',
                'fs.menu.updateFromFile': 'Aggiorna da file',
                'fs.menu.moveTo': 'Sposta in...',
                'fs.menu.copyTo': 'Copia in...',
                'fs.modal.nameDefault': 'Nome',
                'fs.modal.newFolderTitle': 'Nuova Cartella',
                'fs.modal.folderPlaceholder': 'Nome cartella...',
                'fs.modal.newWorkspaceTitle': 'Nuovo Workspace',
                'fs.modal.workspacePlaceholder': 'Nome workspace...',
                'fs.modal.renameFolderTitle': 'Rinomina Cartella',
                'fs.modal.renameWorkspaceTitle': 'Rinomina Workspace',
                'fs.modal.namePlaceholder': 'Inserisci nome...',
                'fs.modal.moveTitle': 'Sposta "{name}"',
                'fs.modal.copyTitle': 'Copia "{name}"',
                'fs.modal.moveToFolderTitle': 'Sposta nella cartella',
                'fs.modal.selectDestination': 'Seleziona la cartella di destinazione:',
                'fs.modal.moveHere': 'Sposta qui',
                'fs.modal.copyHere': 'Copia qui',
                'fs.confirmDeleteFolderNonEmpty': 'Eliminare la cartella "{name}" e tutto il suo contenuto? Questa azione non può essere annullata.',
                'fs.confirmDeleteFolderEmpty': 'Eliminare la cartella vuota "{name}"?',
                'fs.confirmDeleteWorkspace': 'Eliminare il workspace "{name}"? Questa azione non può essere annullata.',
                'fs.alert.updateNameMismatch': 'Il file selezionato non ha lo stesso nome di questo workspace.\n\nWorkspace locale: "{localName}"\nFile selezionato: "{fileName}"',
                'fs.alert.updateReadError': 'Impossibile leggere il file selezionato: {error}',
                'fs.confirm.updateWorkspace': 'Il file selezionato potrebbe essere più vecchio o presentare differenze rispetto a "{name}".\n\nLocale: {localCount} elementi · {localDate}\nFile selezionato: {incomingCount} elementi · {incomingDate}\n\nVuoi continuare e sostituire il workspace locale?',
                'fs.unknownDate': 'Data sconosciuta',
                'fs.toast.duplicated': '"{name}" duplicato',
                'fs.toast.moved': '"{name}" spostato',
                'fs.toast.copied': '"{name}" copiato',
                'fs.toast.deleted': '"{name}" eliminato',
                'fs.toast.updatedFromFile': '"{name}" aggiornato',

                // App Alerts, Toasts, Prompts
                'app.alert.loadWorkspaceError': 'Impossibile caricare il workspace selezionato.',
                'app.alert.noSavedWorkspace': 'Nessun workspace salvato trovato.',
                'app.alert.fluxReadError': 'Errore nella lettura del file .flux: {error}',
                'app.alert.noJsonInArchive': 'Nessun file di progetto JSON trovato nell\'archivio.',
                'app.alert.archiveReadError': 'Errore nella lettura dell\'archivio: {error}',
                'app.alert.jszipMissing': 'Libreria JSZip non caricata.',
                'app.alert.invalidProject': 'Formato del file di progetto non valido.',
                'app.alert.noBoardsInProject': 'Questo file di progetto non contiene lavagne.',
                'app.toast.imported': 'Importato "{name}"',
                'app.alert.noWorkspaceExport': 'Nessun dato del workspace da esportare.',
                'app.alert.exportError': 'Si è verificato un errore durante l\'esportazione del workspace.',
                'app.alert.clipboardImgUnsupported': 'L\'accesso alle immagini negli appunti non è supportato dal browser. Scegli dal dispositivo.',
                'app.alert.noImgInClipboard': 'Nessuna immagine trovata negli appunti.',
                'app.alert.clipboardImgError': 'Impossibile leggere l\'immagine dagli appunti. Assicurati di aver concesso il permesso.',
                'app.pastedPdfName': 'Documento incollato.pdf',
                'app.toast.pdfPasted': 'PDF incollato',
                'app.toast.textPasted': 'Testo incollato',
                'app.toast.imagePasted': 'Immagine incollata',
                'app.toast.pasted': 'Incollato',
                'app.alert.pdfViewerInitError': 'Il visualizzatore PDF non è inizializzato correttamente. Controlla la console.',
                'app.toast.selectToCopy': 'Seleziona un elemento da copiare',
                'app.toast.copiedOne': 'Elemento copiato',
                'app.toast.copiedMany': '{count} elementi copiati',
                'app.toast.clipboardEmpty': 'Gli appunti sono vuoti',
                'app.alert.offlineUpdate': 'Sembri essere offline. Connettiti a Internet per verificare gli aggiornamenti.',
                'app.update.updatingFiles': 'Aggiornamento file...',
                'app.update.reloading': 'Ricaricamento...',
                'app.alert.updateFailed': 'Impossibile completare l\'aggiornamento: {error}',
                'app.confirm.hardReset': 'Ripristinare l\'app? Tutti i dati verranno cancellati.',

                // Onboarding Wizard
                'onboarding.badge': 'Configurazione',

                // Onboarding Welcome & Complete Screens
                'onboarding.welcome.counter': 'Benvenuto',
                'onboarding.welcome.title': 'Benvenuto in Flux',
                'onboarding.welcome.subtitle': 'Il tuo spazio di lavoro digitale per lavagne infinite, PDF, appunti e formule matematiche. Personalizziamolo in pochi rapidi passaggi.',
                'onboarding.welcome.cta': 'Inizia',

                'onboarding.complete.counter': 'Tutto pronto',
                'onboarding.complete.title': 'Benvenuto in Flux!',
                'onboarding.complete.subtitle': 'È tutto configurato e pronto all\'uso. Buon lavoro con il tuo nuovo workspace—potrai modificare ogni preferenza quando vuoi dalle Impostazioni.',
                'onboarding.stepOf': 'Passo {current} di {total}',
                'onboarding.skip': 'Salta',
                'onboarding.next': 'Avanti',
                'onboarding.back': 'Indietro',
                'onboarding.finish': 'Inizia a usare Flux',
                'onboarding.previewLabel': 'Anteprima dal vivo',

                // Onboarding Step 1: Language
                'onboarding.lang.title': 'Scegli la tua lingua',
                'onboarding.lang.subtitle': 'Seleziona la lingua di Flux per menu, pulsanti e suggerimenti. Potrai cambiarla in qualsiasi momento dalle Impostazioni.',
                'onboarding.lang.auto': 'Sistema (Automatica)',
                'onboarding.lang.autoDesc': 'Usa automaticamente la lingua del tuo dispositivo.',
                'onboarding.lang.en': 'English',
                'onboarding.lang.enDesc': 'Usa Flux in inglese.',
                'onboarding.lang.it': 'Italiano',
                'onboarding.lang.itDesc': 'Usa Flux in italiano.',
                'onboarding.lang.previewGreeting': 'Benvenuto in Flux!',
                'onboarding.lang.previewNote': 'Menu, strumenti e guide appariranno in questa lingua.',
                'onboarding.lang.previewBtn': 'Nuovo Workspace',

                // Onboarding Step 2: Device Type
                'onboarding.device.title': 'Che dispositivo stai usando?',
                'onboarding.device.subtitle': 'Flux adatterà i comportamenti predefiniti di tocco e gesti al tuo dispositivo.',
                'onboarding.device.smartphone': 'Smartphone',
                'onboarding.device.smartphoneDesc': 'Schermo touch compatto usato principalmente con le dita.',
                'onboarding.device.tablet': 'Tablet',
                'onboarding.device.tabletDesc': 'Schermo touch medio o grande, con o senza pennino.',
                'onboarding.device.computer': 'Computer',
                'onboarding.device.computerDesc': 'Desktop o portatile con mouse, trackpad e tastiera.',
                'onboarding.device.hintTouch': 'Con "Tieni premuto per selezionare" attivo, l\'anello di avanzamento è disattivato di default.',
                'onboarding.device.hintComputer': 'Con "Tieni premuto per selezionare" attivo, l\'anello di avanzamento usa la dissolvenza di default.',

                // Onboarding Step 3: Top Margin
                'onboarding.margin.title': 'Controlla la parte alta dello schermo',
                'onboarding.margin.subtitle': 'Su alcuni telefoni e tablet la fotocamera o la barra di stato possono coprire i pulsanti in alto.',
                'onboarding.margin.question': 'La barra in alto si vede bene senza essere coperta da notch o barre di stato?',
                'onboarding.margin.ok': 'La vista è corretta (0px)',
                'onboarding.margin.okDesc': 'Non serve aggiungere spazio extra in alto.',
                'onboarding.margin.addSpace': 'Aggiungi spazio in alto',
                'onboarding.margin.addSpaceDesc': 'Abbassa i pulsanti superiori così nulla si sovrappone.',
                'onboarding.margin.minus5': '- 5px',
                'onboarding.margin.plus5': '+ 5px',
                'onboarding.margin.heightLabel': 'Spazio superiore',
                'onboarding.margin.applyWhen': 'Applica quando lo schermo è',
                'onboarding.margin.portrait': 'Verticale',
                'onboarding.margin.landscape': 'Orizzontale',
                'onboarding.margin.both': 'Entrambi',
                'onboarding.margin.previewTopBar': 'Barra superiore',
                'onboarding.margin.previewStatusSafe': 'Margine superiore attuale: {px}px',
                'onboarding.margin.realBarLabel': 'Barra di riferimento in alto — Controlla notch e barra di stato',
                'onboarding.margin.previewSafeHint': 'Tieni i pulsanti sotto la fotocamera o la barra di stato',

                // Onboarding Step 3: Appearance (Theme & UI Style)
                'onboarding.appearance.title': 'Scegli lo stile grafico',
                'onboarding.appearance.subtitle': 'Imposta il tema chiaro o scuro e scegli l\'aspetto dell\'interfaccia che preferisci.',
                'onboarding.appearance.themeLabel': 'Tema colori',
                'onboarding.appearance.styleLabel': 'Stile interfaccia',
                'onboarding.appearance.previewTitle': 'Flux Workspace',
                'onboarding.appearance.previewSubtitle': 'Note, schizzi e PDF in un unico spazio',

                // Onboarding Step 4: Top Bar Layout
                'onboarding.layout.title': 'Posizione della Libreria',
                'onboarding.layout.subtitle': 'Nella barra in alto, da un lato trovi Libreria (lavagne, scene, PDF, timer) e Annulla/Ripeti, dall\'altro Home, Salva e Impostazioni.',
                'onboarding.layout.left': 'Libreria a sinistra',
                'onboarding.layout.leftDesc': 'Libreria e Annulla/Ripeti a sinistra; Home, Salva e Impostazioni a destra.',
                'onboarding.layout.right': 'Libreria a destra',
                'onboarding.layout.rightDesc': 'Home, Salva e Impostazioni a sinistra; Libreria e Annulla/Ripeti a destra.',
                'onboarding.layout.previewLibrary': 'Libreria · Annulla/Ripeti',
                'onboarding.layout.previewActions': 'Home · Salva · Impostazioni',

                // Onboarding Step 5: Gemini Button
                'onboarding.gemini.title': 'Pulsante rapido Gemini',
                'onboarding.gemini.subtitle': 'Flux può mostrare un pulsante Gemini nella barra in alto per aprire velocemente il tuo assistente AI quando ti serve aiuto.',
                'onboarding.gemini.show': 'Mostra pulsante Gemini',
                'onboarding.gemini.showDesc': 'Mostra il collegamento rapido a Gemini nella barra superiore.',
                'onboarding.gemini.hide': 'Nascondi pulsante Gemini',
                'onboarding.gemini.hideDesc': 'Mantieni la barra superiore più pulita senza il pulsante Gemini.',
                'onboarding.gemini.previewTooltip': 'Apri Gemini',
                'onboarding.gemini.previewWindowTitle': 'Gemini Companion',
                'onboarding.gemini.previewWindowBody': 'Fai domande all\'AI accanto alla tua lavagna',

                // Onboarding Step 6: Grid & Measurement Unit
                'onboarding.grid.title': 'Griglia e unità di misura',
                'onboarding.grid.subtitle': 'Scegli lo sfondo guida della lavagna e l\'unità usata per mostrare le dimensioni delle selezioni.',
                'onboarding.grid.styleLabel': 'Griglia di sfondo',
                'onboarding.grid.none': 'Nessuna',
                'onboarding.grid.dots': 'Punti',
                'onboarding.grid.squares': 'Quadretti',
                'onboarding.grid.lines': 'Righe',
                'onboarding.grid.spacing': 'Spaziatura',
                'onboarding.grid.opacity': 'Opacità',
                'onboarding.grid.unit': 'Unità di misura',
                'onboarding.grid.previewHidden': 'Griglia disattivata',

                // Onboarding Step 7: Selection Method
                'onboarding.selection.title': 'Come vuoi selezionare gli elementi?',
                'onboarding.selection.subtitle': 'Puoi scegliere se avere il pulsante Seleziona nella barra in basso oppure tenere premuto direttamente sulla lavagna per selezionare.',
                'onboarding.selection.toolTitle': 'Pulsante Seleziona nella barra',
                'onboarding.selection.toolDesc': 'Mostra la freccia Seleziona nella barra in basso. Toccala per scegliere, spostare o riquadrare gli elementi.',
                'onboarding.selection.holdTitle': 'Tieni premuto per selezionare',
                'onboarding.selection.holdDesc': 'Nasconde il tasto Seleziona per una barra più essenziale. Tieni premuto sulla lavagna per selezionare o tracciare un\'area.',
                'onboarding.selection.holdDelay': 'Durata pressione',
                'onboarding.selection.previewHintTool': 'Tocca Seleziona, poi tocca o trascina sugli elementi.',
                'onboarding.selection.previewHintHold': 'Tieni premuto per {ms}ms ovunque per selezionare.',

                // Onboarding Step 8: Drawing, Palm Rejection & Straighten
                'onboarding.drawing.title': 'Scrittura e linee dritte',
                'onboarding.drawing.subtitle': 'Scegli come gestire il palmo quando scrivi con un pennino e se trasformare un tratto tenuto fermo in una linea dritta.',
                'onboarding.drawing.palmLabel': 'Input di disegno e Palm Rejection',
                'onboarding.drawing.palmAuto': 'Auto (Consigliato)',
                'onboarding.drawing.palmAutoDesc': 'Scrivi con dito o pennino; appena viene rilevato il pennino, le dita spostano e zoomano la lavagna.',
                'onboarding.drawing.palmStylus': 'Solo pennino',
                'onboarding.drawing.palmStylusDesc': 'Solo il pennino può scrivere; le dita spostano e zoomano sempre.',
                'onboarding.drawing.palmOff': 'Dito e pennino',
                'onboarding.drawing.palmOffDesc': 'Sia le dita che il pennino disegnano normalmente senza filtri.',
                'onboarding.drawing.straightenLabel': 'Tieni fermo per raddrizzare',
                'onboarding.drawing.straightenDesc': 'Fermati un attimo alla fine di un tratto a penna per trasformarlo in una linea dritta.',
                'onboarding.drawing.straightenOn': 'Attivo',
                'onboarding.drawing.straightenOff': 'Disattivato',
                'onboarding.drawing.previewStylusWrites': 'Il pennino scrive',
                'onboarding.drawing.previewFingerDraws': 'Il dito scrive',
                'onboarding.drawing.previewFingerPans': 'Il dito sposta la lavagna',
                'onboarding.drawing.previewSnapOn': 'Tieni fermo alla fine → linea dritta',
                'onboarding.drawing.previewSnapOff': 'Il tratto resta a mano libera',

                // Onboarding: Tool-Specific Bar Position
                'onboarding.toolBarPos.title': 'Posizione barra strumenti',
                'onboarding.toolBarPos.subtitle': 'Scegli dove visualizzare la barra contestuale di ogni strumento (penna, testo, forme, linee, immagini e PDF) sulla lavagna. La scelta verrà applicata a tutte le barre.',
                'onboarding.toolBarPos.note': 'Potrai comunque spostare singolarmente ogni barra in seguito usando il pulsante Sposta direttamente sulla lavagna.',
                'onboarding.toolBarPos.previewBadge': 'Barra strumento',
                'onboarding.toolBarPos.previewStatus': 'Tutte le barre ancorate: {pos}',

                // Onboarding Step 9: Text Editor & Syntax Highlighting
                'onboarding.editor.title': 'Editor delle note di testo',
                'onboarding.editor.subtitle': 'Scegli tra un editor semplice senza simboli oppure un editor avanzato con Markdown e formule matematiche LaTeX.',
                'onboarding.editor.plainTitle': 'Editor Semplice',
                'onboarding.editor.plainDesc': 'Scrittura pulita e immediata, senza codici di formattazione.',
                'onboarding.editor.markdownTitle': 'Editor Markdown + LaTeX',
                'onboarding.editor.markdownDesc': 'Supporta titoli, grassetto, elenchi, tabelle, link e formule matematiche.',
                'onboarding.editor.syntaxLabel': 'Evidenziazione sintassi',
                'onboarding.editor.syntaxDesc': 'Colora titoli, grassetto e formule mentre scrivi in Markdown.',
                'onboarding.editor.previewSamplePlain': 'Appunti lezione\nRicorda di ripassare il capitolo 3.',
                'onboarding.editor.previewSampleMarkdown': '# Appunti di studio\n**Formula** chiave: $E = mc^2$',
                'onboarding.editor.previewCodeLabel': 'Editor',
                'onboarding.editor.previewResultLabel': 'Sulla lavagna',

                // Onboarding Step 10: PDF Toolbar Position
                'onboarding.pdf.title': 'Barra strumenti PDF',
                'onboarding.pdf.subtitle': 'Quando apri un documento PDF, dove preferisci avere la barra per evidenziare e aggiungere commenti?',
                'onboarding.pdf.bottom': 'In basso',
                'onboarding.pdf.bottomDesc': 'Ancorata al bordo inferiore, comoda da raggiungere con il pollice.',
                'onboarding.pdf.top': 'In alto',
                'onboarding.pdf.topDesc': 'Ancorata al bordo superiore, lasciando libera la parte inferiore.',
                'onboarding.pdf.previewDoc': 'Appunti Lezione.pdf',
                'onboarding.pdf.previewBadgeBottom': 'Barra in basso',
                'onboarding.pdf.previewBadgeTop': 'Barra in alto'
            }
        };
    }

    init() {
        let saved = 'auto';
        try {
            const raw = localStorage.getItem(this.storageKey);
            if (raw === 'auto' || (raw && Object.prototype.hasOwnProperty.call(this.locales, raw))) {
                saved = raw;
            }
        } catch (_) {}

        this.mode = saved;
        this.resolvedLang = this.resolveLanguage(saved);

        if (typeof document !== 'undefined') {
            if (document.documentElement) {
                document.documentElement.lang = this.resolvedLang;
            }
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => {
                    this.applyTranslations(document);
                }, { once: true });
            } else {
                this.applyTranslations(document);
            }
        }

        return this.resolvedLang;
    }

    resolveLanguage(mode = this.mode) {
        if (mode && mode !== 'auto' && Object.prototype.hasOwnProperty.call(this.locales, mode)) {
            return mode;
        }
        const candidates = (typeof navigator !== 'undefined')
            ? (Array.isArray(navigator.languages) && navigator.languages.length > 0
                ? navigator.languages
                : [navigator.language || navigator.userLanguage || 'en'])
            : ['en'];

        const primary = String(candidates[0] || '').toLowerCase();
        if (primary.startsWith('it')) {
            return 'it';
        }
        const base = primary.split('-')[0];
        if (base && Object.prototype.hasOwnProperty.call(this.locales, base)) {
            return base;
        }
        return 'en';
    }

    getMode() {
        return this.mode;
    }

    getResolvedLanguage() {
        return this.resolvedLang;
    }

    registerLocale(code, label, dictionary) {
        if (!code || !dictionary || typeof dictionary !== 'object') return;
        const normalizedCode = String(code).trim().toLowerCase();
        if (!normalizedCode) return;

        this.localeLabels[normalizedCode] = label || normalizedCode.toUpperCase();
        this.locales[normalizedCode] = {
            ...(this.locales[normalizedCode] || {}),
            ...dictionary
        };

        if (this.mode === 'auto' || this.mode === normalizedCode) {
            this.resolvedLang = this.resolveLanguage(this.mode);
            if (typeof document !== 'undefined' && document.documentElement) {
                document.documentElement.lang = this.resolvedLang;
            }
            this.applyTranslations(document);
        }
    }

    getRegisteredLocales() {
        return Object.keys(this.locales).map(code => ({
            code,
            label: this.localeLabels[code] || code.toUpperCase()
        }));
    }

    setLanguage(mode, persist = true) {
        const validMode = (mode === 'auto' || (mode && Object.prototype.hasOwnProperty.call(this.locales, mode)))
            ? mode
            : 'auto';

        this.mode = validMode;
        this.resolvedLang = this.resolveLanguage(validMode);

        if (persist) {
            try {
                localStorage.setItem(this.storageKey, validMode);
            } catch (_) {}
        }

        if (typeof document !== 'undefined') {
            if (document.documentElement) {
                document.documentElement.lang = this.resolvedLang;
            }
            this.applyTranslations(document);
        }

        const payload = { mode: this.mode, lang: this.resolvedLang };
        this.listeners.forEach(cb => {
            try {
                cb(payload);
            } catch (err) {
                console.warn('FluxI18n listener error:', err);
            }
        });

        return this.resolvedLang;
    }

    t(key, vars = null) {
        if (!key) return '';
        const activeDict = this.locales[this.resolvedLang];
        const fallbackDict = this.locales.en;

        let text;
        if (activeDict && Object.prototype.hasOwnProperty.call(activeDict, key)) {
            text = activeDict[key];
        } else if (fallbackDict && Object.prototype.hasOwnProperty.call(fallbackDict, key)) {
            text = fallbackDict[key];
        } else {
            text = key;
        }

        if (vars && typeof vars === 'object') {
            text = String(text).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
                if (Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null) {
                    return String(vars[name]);
                }
                return match;
            });
        }

        return text;
    }

    applyTranslations(root = document) {
        if (!root || typeof root.querySelectorAll !== 'function') return;

        const translateEl = (el) => {
            if (!el || el.nodeType !== 1) return;
            const textKey = el.getAttribute('data-i18n');
            if (textKey) {
                el.textContent = this.t(textKey);
            }
            const placeholderKey = el.getAttribute('data-i18n-placeholder');
            if (placeholderKey) {
                el.placeholder = this.t(placeholderKey);
            }
            const titleKey = el.getAttribute('data-i18n-title');
            if (titleKey) {
                el.title = this.t(titleKey);
            }
            const ariaKey = el.getAttribute('data-i18n-aria');
            if (ariaKey) {
                el.setAttribute('aria-label', this.t(ariaKey));
            }
        };

        if (root.nodeType === 1) {
            translateEl(root);
        }

        root.querySelectorAll('[data-i18n]').forEach(el => {
            el.textContent = this.t(el.getAttribute('data-i18n'));
        });
        root.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            el.placeholder = this.t(el.getAttribute('data-i18n-placeholder'));
        });
        root.querySelectorAll('[data-i18n-title]').forEach(el => {
            el.title = this.t(el.getAttribute('data-i18n-title'));
        });
        root.querySelectorAll('[data-i18n-aria]').forEach(el => {
            el.setAttribute('aria-label', this.t(el.getAttribute('data-i18n-aria')));
        });
    }

    onChange(cb) {
        if (typeof cb !== 'function') return () => {};
        this.listeners.add(cb);
        return () => this.listeners.delete(cb);
    }
}

window.FluxI18n = FluxI18n;
window.fluxI18n = new FluxI18n();
window.t = (key, vars) => window.fluxI18n.t(key, vars);
window.fluxI18n.init();
