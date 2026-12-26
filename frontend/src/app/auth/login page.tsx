'use client'

import { useState } from 'react'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })

      if (!response.ok) {
        const err = await response.json()
        setError(err.error || 'Login failed')
        return
      }

      const data = await response.json()
      // Store token and redirect
      localStorage.setItem('token', data.token)
      window.dispatchEvent(new Event('authChanged'))
      // In a real app, redirect to dashboard
      console.log('Login successful, user:', data.user.firstName)

    } catch (err) {
      setError('Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white p-8">
      <div className="max-w-md mx-auto">
        <h2 className="text-2xl font-bold mb-6 text-center">Sign In</h2>

        {error && (
          <div className="mb-4 p-3 rounded bg-red-600 text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block mb-2 text-sm font-medium">Email address</label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              name="email"
              autoComplete="email"
              required
              className="w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-white placeholder-gray-400 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block mb-2 text-sm font-medium">Password</label>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              name="password"
              autoComplete="current-password"
              required
              className="w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-white placeholder-gray-400 focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-2 rounded transition-colors disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-sm text-gray-400">
            Don't have an account?{' '}
            <a href="/auth/signup" className="text-blue-500 font-medium underline">
              Sign Up
            </a>
          </p>
        </div>

        <div className="mt-6">
          <p className="text-sm text-gray-400">
            Or continue with:
          </p>
          <div className="flex justify-center gap-4 mt-4">
            <button
              type="button"
              className="flex-1 bg-gray-800 hover:bg-gray-700 text-white font-medium py-2 rounded border border-gray-600"
            >
              Continue with Google
              <svg className="w-4 h-4 ml-2" viewBox="0 0 24 24">
                <path fill="currentColor" d="M12 0c-6.626 0-12 5.373-12 12 0 5.373 3.438 7.11 5.628 9.472-.384.163-.767.288-1.186.371 3.885.678 7.956 1.998 10.18 4.336-.91.532-1.186.815-1.186 1.472 0 .653.338.964.823 1.195-.088.077-.186.156-.286.224 5.72.378 10.81.73 14.26 2.347-1.825 1.293-3.076 3.456-3.96 4.174-.684.235-1.378.392-2.154.473-.541.058-.986.15-1.349.234-.297.07-1.523.05-2.711-.05-.695 0-1.334.05-1.949.05-1.011 0-2.094-.06-3.088-.18 1.595-.35 2.946-.855 4.368-1.808-.056-.123-.026-.252.013-.368 0 0 .117-.06.146-.122.167-.317.31-.512.31-.814 0-1.145-.23-1.497-.55 2.627 1.468 6.118 4.488 9.367 8.816 2.09 1.708 4.344 2.988 6.608 3.644-12.424-3.908-12-12 0z"/>
              </svg>
            </button>
            <button
              type="button"
              className="flex-1 bg-gray-800 hover:bg-gray-700 text-white font-medium py-2 rounded border border-gray-600"
            >
              Continue with Microsoft
              <svg className="w-4 h-4 ml-2" viewBox="0 0 24 24">
                <path fill="currentColor" d="M16 8l-6-6-2 12 8 4 6-6 2 12h-8zM4 20l8.96-5.67L4 8v12zM2 4l6.94 4.53L2 12v8l6.94 4.08L2 20l6.94-4.53L22 12l6.94-4.08L22 4l-6.94-4.53L2 4z"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}