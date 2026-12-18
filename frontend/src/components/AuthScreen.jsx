import { useState } from 'react'
import {
  confirmRegistration, finishPasswordReset, login, passwordProblems, register, resendCode, setFirstPassword,
  startPasswordReset,
} from '../auth'
import { MOCK } from '../config'
import { DoorIn, Key, Mail, Shield } from './icons'
import PasswordField from './PasswordField'
import HeroLanding from './HeroLanding'
import { BuildingsSection, BuiltOnAws, FaqSection, Footer, HowSection, ImpactSection, ProductSection, SafetySection } from './LandingSections'

const FLATS = Array.from({ length: 50 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`)

function friendly(err) {
  const n = err?.name || ''
  if (n === 'NotAuthorizedException') return 'Incorrect email or password.'
  if (n === 'UsernameExistsException') return 'An account with this email already exists. Sign in instead.'
  if (n === 'CodeMismatchException') return 'That code is not right. Check the latest email from GridGuard.'
  if (n === 'ExpiredCodeException') return 'That code has expired. Send a new one.'
  if (n === 'LimitExceededException' || n === 'TooManyRequestsException') return 'Too many attempts. Wait a minute and try again.'
  if (n === 'InvalidPasswordException') return 'Password needs 6+ characters with an uppercase letter, a lowercase letter, a number and a special character.'
  if (n === 'UserNotConfirmedException') return 'Please confirm your email first.'
  return err?.message || 'Something went wrong. Try again.'
}

function Rules({ pw }) {
  const all = [['6+ characters', pw.length >= 6], ['uppercase', /[A-Z]/.test(pw)], ['lowercase', /[a-z]/.test(pw)], ['number', /[0-9]/.test(pw)], ['special character', /[^A-Za-z0-9]/.test(pw)]]
  return (
    <div className="pw-rules" aria-live="polite">
      {all.map(([t, ok]) => <span key={t} className={ok ? 'ok' : ''}>{ok ? '✓' : '○'} {t}</span>)}
    </div>
  )
}

export default function AuthScreen({ onSignedIn }) {
  // Mock-only: ?auth=signin|signup|verify|forgot opens a step directly (screenshots). Ignored when connected to AWS.
  const [step, setStep] = useState(() => (MOCK && new URLSearchParams(window.location.search).get('auth')) || 'choose')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [flat, setFlat] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  function toCard(s) {
    go(s)
    document.getElementById('auth-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  function go(s) {
    setStep(s)
    setError('')
    setInfo('')
  }

  async function run(fn) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(friendly(err))
    } finally {
      setBusy(false)
    }
  }

  const signIn = (e) => {
    e.preventDefault()
    run(async () => {
      const res = await login(email, password)
      if (res.needsNewPassword) go('newpw')
      else if (res.needsConfirm) { await resendCode(email); go('verify') }
      else onSignedIn(res.session)
    })
  }

  const signUp = (e) => {
    e.preventDefault()
    const probs = passwordProblems(password)
    if (probs.length) return setError(`Password needs ${probs.join(', ')}.`)
    if (password !== password2) return setError('The two passwords do not match.')
    if (!flat) return setError('Choose your flat.')
    run(async () => {
      await register({ name, email, flat, password })
      go('verify')
    })
  }

  const verify = (e) => {
    e.preventDefault()
    run(async () => {
      await confirmRegistration(email, code)
      const res = await login(email, password)   // straight into the resident view of the chosen flat
      if (res.session) onSignedIn(res.session)
      else go('signin')
    })
  }

  const forgot = (e) => {
    e.preventDefault()
    run(async () => {
      await startPasswordReset(email)
      go('reset')
      setInfo(`If an account exists for ${email}, a 6-digit code is on its way.`)
    })
  }

  const reset = (e) => {
    e.preventDefault()
    const probs = passwordProblems(password)
    if (probs.length) return setError(`Password needs ${probs.join(', ')}.`)
    run(async () => {
      await finishPasswordReset(email, code, password)
      setPassword('')
      setCode('')
      go('signin')
      setInfo('Password changed. Sign in with your new password.')
    })
  }

  const firstPassword = (e) => {
    e.preventDefault()
    const probs = passwordProblems(password2)
    if (probs.length) return setError(`Password needs ${probs.join(', ')}.`)
    run(async () => onSignedIn((await setFirstPassword(password2)).session))
  }

  const Back = ({ to = 'choose', label = 'Back' }) => <button type="button" className="back" onClick={() => go(to)}>← {label}</button>
  const Err = () => (error ? <p className="error" role="alert">{error}</p> : null)
  const Info = () => (info ? <p className="ok-msg" role="status">{info}</p> : null)
  const emailField = (autoFocus = false) => (
    <label className="field"><span className="label">Email</span>
      <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={autoFocus} />
    </label>
  )

  return (
    <div className="landing">
      <HeroLanding onDemo={() => toCard('choose')} onSignIn={() => toCard('signin')} />
      <ProductSection />
      <HowSection />

      <section className="land-sec demo-sec" id="demo" aria-labelledby="demo-h">
        <div className="demo-copy">
          <div className="eyebrow">Live demo</div>
          <h2 id="demo-h" className="land-h">Try the live building.</h2>
          <p className="land-tag">A simulated 50-flat building runs on AWS right now. Create a resident account in under a minute and set your own ready-by time, or sign in as building management.</p>
          <BuiltOnAws />
        </div>
      <section className="auth-card" id="auth-card" aria-live="polite">
        {step === 'choose' && (
          <>
            <div className="eyebrow">Welcome</div>
            <h2 style={{ marginTop: 10 }}>Are you already living here?</h2>
            <p className="lede">Choose the option that fits you. Building management uses the same sign-in.</p>
            <button className="choice" onClick={() => go('signin')}>
              <span className="ic" style={{ color: 'var(--heat)' }}><Key /></span>
              <span><div className="t1">Yes, I already have a GridGuard login</div><div className="t2">Sign in with your email and password</div></span>
              <span className="arrow">→</span>
            </button>
            <button className="choice" onClick={() => go('signup')}>
              <span className="ic" style={{ color: 'var(--cold)' }}><DoorIn /></span>
              <span><div className="t1">I'm new here / just moved in</div><div className="t2">Create your account and go straight to your flat</div></span>
              <span className="arrow">→</span>
            </button>
            {MOCK && (
              <div className="quick-enter">
                <div className="eyebrow">Demo mode · try it without an account</div>
                <div className="row">
                  <button type="button" className="btn ghost" onClick={() => run(async () => onSignedIn((await login('admin@gridguard.demo', 'Admin12345')).session))}>Enter as building admin</button>
                  <button type="button" className="btn ghost" onClick={() => run(async () => onSignedIn((await login('asha@gridguard.demo', 'Resident123')).session))}>Enter as resident (F07)</button>
                </div>
                <p className="footnote">Verification code in demo mode: 123456.</p>
              </div>
            )}
          </>
        )}

        {step === 'signin' && (
          <form onSubmit={signIn}>
            <Back />
            <div className="eyebrow">Existing resident or admin</div>
            <h2>Welcome back</h2>
            {emailField(true)}
            <PasswordField label="Password" value={password} onChange={setPassword} />
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="btn link" onClick={() => go('forgot')}>Forgot password?</button>
              <button type="button" className="btn link" onClick={() => go('signup')}>New here? Create an account</button>
            </div>
            <Err /><Info />
            <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
        )}

        {step === 'newpw' && (
          <form onSubmit={firstPassword}>
            <div className="eyebrow">First sign-in</div>
            <h2>Choose your own password</h2>
            <p className="lede">Your account was created by the building admin. Pick a password only you know.</p>
            <PasswordField label="New password" value={password2} onChange={setPassword2} autoComplete="new-password" />
            <Rules pw={password2} />
            <Err />
            <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Set password and continue'}</button>
          </form>
        )}

        {step === 'signup' && (
          <form onSubmit={signUp}>
            <Back />
            <div className="steps" aria-hidden="true"><span className="on" /><span /><span /></div>
            <div className="eyebrow">New resident · step 1 of 3</div>
            <h2>Create your account</h2>
            <label className="field"><span className="label">Your name</span>
              <input type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoFocus />
            </label>
            {emailField()}
            <label className="field"><span className="label">Your flat</span>
              <select value={flat} onChange={(e) => setFlat(e.target.value)} required>
                <option value="">Select flat…</option>
                {FLATS.map((f, i) => <option key={f} value={f}>{f} · floor {Math.floor(i / 5) + 1}</option>)}
              </select>
            </label>
            <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="new-password" />
            <Rules pw={password} />
            <PasswordField label="Repeat password" value={password2} onChange={setPassword2} autoComplete="new-password" />
            <Err />
            <button className="btn primary block" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
            <div className="trust"><Shield /><span>Your password is encrypted and stored by Amazon Cognito. Nobody at GridGuard or your society can read it, not even the developers. You can always reset it by email.</span></div>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={verify}>
            <div className="steps" aria-hidden="true"><span className="on" /><span className="on" /><span /></div>
            <div className="eyebrow">Step 2 of 3 · confirm your email</div>
            <h2>Check your inbox</h2>
            <p className="lede"><Mail style={{ width: 16, height: 16, verticalAlign: -3, marginRight: 6 }} />We sent a 6-digit code to <b>{email}</b>.</p>
            <label className="field"><span className="label">Verification code</span>
              <input className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
            </label>
            <Err /><Info />
            <button className="btn primary block" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Confirm email'}</button>
            <button type="button" className="btn link" onClick={() => run(async () => { await resendCode(email); setInfo('A new code is on its way.') })}>Send a new code</button>
          </form>
        )}

        {step === 'forgot' && (
          <form onSubmit={forgot}>
            <Back to="signin" />
            <div className="eyebrow">Reset password</div>
            <h2>Forgot your password?</h2>
            <p className="lede">Enter your email. We'll send a code to set a new one.</p>
            {emailField(true)}
            <Err />
            <button className="btn primary block" disabled={busy}>{busy ? 'Sending…' : 'Send reset code'}</button>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={reset}>
            <Back to="signin" />
            <div className="eyebrow">Reset password</div>
            <h2>Set a new password</h2>
            <Info />
            <label className="field"><span className="label">Code from the email</span>
              <input className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
            </label>
            <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" />
            <Rules pw={password} />
            <Err />
            <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
          </form>
        )}
      </section>
      </section>

      <ImpactSection />
      <SafetySection />
      <BuildingsSection />
      <FaqSection />
      <Footer />
    </div>
  )
}
