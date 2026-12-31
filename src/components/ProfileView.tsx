import React, { useState } from 'react';
import { User, Shield, Github, Server, Check, Copy, ExternalLink, Tv, HardDrive } from 'lucide-react';

export const ProfileView: React.FC = () => {
  const [copied, setCopied] = useState(false);

  const copyInstructions = () => {
    navigator.clipboard.writeText(`git init\ngit add .\ngit commit -m "Initial KAMBO BRAND TV deployment"\ngit branch -M main\ngit remote add origin <YOUR_GITHUB_REPO_URL>\ngit push -u origin main`);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      {/* Header */}
      <div className="border-b border-slate-800 pb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-3">
            <User className="w-7 h-7 text-red-500" />
            Account & Deployment Center
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Manage your KAMBO BRAND TV profile, streaming quality, and cloud deployment guides.
          </p>
        </div>
      </div>

      {/* Profile Card */}
      <div className="bg-slate-900 rounded-3xl border border-slate-800 p-6 sm:p-8 space-y-6 shadow-xl">
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <div className="w-20 h-20 rounded-2xl bg-gradient-to-tr from-red-600 to-orange-500 flex items-center justify-center shadow-lg shadow-red-600/30 text-white font-black text-3xl">
            K
          </div>
          <div className="space-y-1 text-center sm:text-left">
            <h2 className="text-xl font-bold text-white">Kambo Viewer VIP</h2>
            <p className="text-xs text-slate-400">kambo.viewer@kambobrandtv.com • Premium Plan</p>
            <div className="flex items-center justify-center sm:justify-start gap-2 pt-2">
              <span className="px-2.5 py-1 bg-red-600/20 border border-red-500/30 text-red-400 text-[10px] font-bold rounded-lg uppercase">
                Ultra HD Streaming Enabled
              </span>
              <span className="px-2.5 py-1 bg-emerald-600/20 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold rounded-lg uppercase">
                Backend Connected
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-800/80">
          <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-1">
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <Tv className="w-3.5 h-3.5 text-red-500" />
              Streaming Quality
            </span>
            <p className="text-sm font-bold text-white">1080p / 4K HDR</p>
          </div>
          <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-1">
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-orange-500" />
              Offline Downloads
            </span>
            <p className="text-sm font-bold text-white">Enabled (High Speed)</p>
          </div>
          <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-1">
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-emerald-500" />
              Parental Control
            </span>
            <p className="text-sm font-bold text-white">PIN Protected (All Ages)</p>
          </div>
        </div>
      </div>

      {/* GitHub & Render Deployment Guide */}
      <div className="bg-slate-900 rounded-3xl border border-slate-800 p-6 sm:p-8 space-y-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <Server className="w-5 h-5 text-red-500" />
            Publish to GitHub & Render
          </h3>
          <button
            onClick={copyInstructions}
            className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied Commands' : 'Copy Git Commands'}
          </button>
        </div>

        <div className="space-y-4 text-xs text-slate-300 leading-relaxed">
          <div className="space-y-2">
            <h4 className="font-semibold text-white flex items-center gap-2">
              <Github className="w-4 h-4 text-slate-200" />
              Step 1: Push Project to GitHub
            </h4>
            <pre className="p-4 bg-slate-950 rounded-xl border border-slate-800 font-mono text-slate-300 overflow-x-auto">
{`git init
git add .
git commit -m "Deploy KAMBO BRAND TV to production"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/kambo-brand-tv.git
git push -u origin main`}
            </pre>
          </div>

          <div className="space-y-2 pt-2">
            <h4 className="font-semibold text-white flex items-center gap-2">
              <Server className="w-4 h-4 text-red-500" />
              Step 2: Deploy on Render
            </h4>
            <ol className="list-decimal list-inside space-y-1 text-slate-400 pl-1">
              <li>Log in to your <a href="https://dashboard.render.com" target="_blank" rel="noreferrer" className="text-red-400 underline inline-flex items-center gap-1">Render Dashboard <ExternalLink className="w-3 h-3" /></a>.</li>
              <li>Click <strong>New</strong> and select <strong>Web Service</strong>.</li>
              <li>Connect your GitHub repository (`kambo-brand-tv`).</li>
              <li>Render automatically detects `render.yaml` with build command (`npm install && npm run build`) and start command (`npm start`).</li>
              <li>Add your environment variables (`GEMINI_API_KEY`) in the Render dashboard and click <strong>Create Web Service</strong>!</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
};
