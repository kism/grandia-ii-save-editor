// The bar's Info, Language and Look windows, and the warning that comes with "Allow dangerous edits"
import { signal } from '@preact/signals'
import { version } from '../../package.json'
import { boring, LOOKS, look, pixelText, setLook, setPixelText } from '../look'
import { LANGUAGES, language, t } from '../strings'
import { Picker } from './picker'

export const menu = signal<'info' | 'language' | 'look' | 'dangerous'>()
const close = () => {
  menu.value = undefined
}

// The warning has been read: ticking the box again doesn't bring it back (main.tsx remembers it with the options)
export const warned = signal(false)

const InfoWindow = () => (
  <Picker
    id="info"
    title={t('Info')}
    open={menu.value === 'info'}
    onClose={close}
    footer={
      <p>
        <span id="version">v{version}</span>{' '}
        <a href="https://github.com/kism/grandia-ii-save-editor">kism/grandia-ii-save-editor</a>
      </p>
    }
  >
    <p>
      {t(
        'Made with Claude Opus 5.5 and 5.6, tested with my current Anniversary Edition playthrough, where I keep a copy of every revision of my save.',
      )}
    </p>
    {language !== 'en' && (
      <p id="translation-note">
        {t(
          "Item, magic and skill names and descriptions, and room and area names, are the game's own text from the PC version. Everything else was translated by Claude and not yet checked by a native speaker. Story events stay in English.",
        )}
      </p>
    )}
    <ul>
      <li>
        <a href="https://steamcommunity.com/sharedfiles/filedetails/?id=565784557">{t('My Steam guide')}</a>
      </li>
      <li>
        <a href="https://steamcommunity.com/sharedfiles/filedetails/?id=1965181214">{t("Cofeiini's Steam guide")}</a>
      </li>
    </ul>
  </Picker>
)

// Picking one reloads the page in it (the static page is translated once), remembered and in the URL so a link keeps it.
// Leaving with edits not downloaded asks first (beforeunload, main.tsx)
const LanguageWindow = () => (
  <Picker id="language" title={t('Language')} open={menu.value === 'language'} onClose={close}>
    <div id="language-list" role="radiogroup" aria-labelledby="language-title">
      {Object.entries(LANGUAGES).map(([code, name]) => (
        <label class="option" lang={code}>
          <input
            type="radio"
            name="language"
            value={code}
            checked={code === language}
            onChange={() => {
              localStorage.setItem('lang', code)
              const url = new URL(location.href)
              url.searchParams.set('lang', code)
              location.assign(url)
            }}
          />
          <span>{name}</span>
        </label>
      ))}
    </div>
  </Picker>
)

// From the game's own look to the plainest (look.ts). Picking one applies it at once, so the page shows it behind the
// window
const LookWindow = () => (
  <Picker id="look" title={t('Look')} open={menu.value === 'look'} onClose={close}>
    <div id="look-list" role="radiogroup" aria-labelledby="look-title">
      {LOOKS.map(({ id, name, note }) => (
        <label class="option">
          <input type="radio" name="look" value={id} checked={look.value === id} onChange={() => setLook(id)} />
          <span>
            {name()}
            <small>{note()}</small>
          </span>
        </label>
      ))}
    </div>
    {/* Apart from the looks: bitmapText.ts's canvas, with the game theme only */}
    <div id="look-options">
      <label class="option">
        <input
          type="checkbox"
          id="pixel-text"
          checked={pixelText.value}
          disabled={boring.value}
          onChange={(e) => setPixelText(e.currentTarget.checked)}
        />{' '}
        <span>
          <span>{t('Pixel-perfect text')}</span>
          <small>{t("The game's font drawn on a canvas; slow on phones")}</small>
        </span>
      </label>
    </div>
  </Picker>
)

const DangerousWindow = () => (
  <Picker
    id="dangerous"
    title={t('Dangerous edits')}
    close={t('OK')}
    open={menu.value === 'dangerous'}
    onClose={() => {
      warned.value = true
      close()
    }}
  >
    <p>
      {t(
        "Unticking Game rules lifts the game's limits: values past what the game allows can crash it or behave oddly.",
      )}
    </p>
    <p>
      {t(
        "Search locations changes where the save loads. A room with a save point puts you on it. Others put you at an entrance taken from the game's maps, which is less tested. A few have neither, and X, Y, Z (Y is height) stay as they were.",
      )}
    </p>
    <p>
      {t(
        'Story moves the plot to any point the game sets, without what the scenes and bosses in between give: special moves the game opens for upgrading after a boss stay locked.',
      )}
    </p>
    <p class="warning">{t('A bad spot or story point can leave you stuck: keep a copy of the original save.')}</p>
  </Picker>
)

export const Menus = () => (
  <>
    <InfoWindow />
    <LanguageWindow />
    <LookWindow />
    <DangerousWindow />
  </>
)
