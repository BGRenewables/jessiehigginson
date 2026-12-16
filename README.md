# Jessie Higginson – website and site editor

A rebuild of jessiehigginson.co.uk that runs free on **GitHub Pages**. It includes a built-in editor at `/admin/` for changing text, uploading pictures, managing pages and writing blog posts without touching code.

```
index.html            the public site (it reads everything from data/content.json)
assets/               site styles and script
data/content.json     ALL text, captions, pages, menu and blog posts
images/uploads/       pictures added through the editor
images/imported/      pictures copied from the old Squarespace site
admin/                the editor
404.html              sends old Squarespace links (e.g. /constructions) to the new pages
scripts/ + .github/   one-click job that copies the old site's images into this repo
```

## 1. Put it on GitHub (one-off, about 10 minutes)

1. Create a GitHub account if you don't have one, then **New repository**. For example, name it `jessiehigginson-site` and make it **Public** (free Pages needs a public repository).
2. On the new repository page, click **uploading an existing file**, drag in **everything inside this folder** (including the hidden `.github` folder and `.nojekyll` file), and click **Commit changes**.
   *Tip: hidden files can be fiddly to drag. GitHub Desktop or `git push` uploads everything reliably.*
3. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, then branch `main` and folder `/ (root)`, and click **Save**.
4. After a minute the site is live at `https://<your-username>.github.io/jessiehigginson-site/`.

## 2. Copy the images into your repository

Out of the box, pictures still load from Squarespace's image server, so the site works straight away. Before cancelling Squarespace, copy them across:

**Actions tab → "Import images into the repo" → Run workflow.**

It downloads every image into `images/imported/` and updates `data/content.json` to use those copies. It takes about a minute, and you only run it once.

## 3. Use the editor

Open `https://<your-site>/admin/`.

1. Click **GitHub** (top right) and connect with a *fine-grained personal access token*. The dialog explains each step:
   only this repository, **Contents: Read and write**. The token is stored only in your browser.
2. Edit anything. The live preview on the right updates as you type.
3. Click **Publish** (or Ctrl/⌘+S). Text and new pictures are saved to GitHub in one commit, and the live site updates in about a minute.

What you can do in the editor:

| Area | Features |
|---|---|
| Settings & style | title, contact details, Instagram, footer, colours, font, animations, contact-form service |
| Home page | feature image and caption, intro text, grid of portfolio sections |
| Menu & pages | add, rename, reorder or delete pages; dropdown groups; page types: gallery, text + images, blog, contact |
| Gallery pages | drag-and-drop upload (photos auto-resized to 2400px), drag to reorder, title, caption, year, series tags, status (available/sold + price), default layout, cover image |
| Blog | new, edit or delete posts, date, topics, multiple pictures, search |
| Safety | undo/redo, drafts kept in the browser until published, warning if the site was changed elsewhere, JSON backup/import |

Text fields accept simple formatting: a blank line starts a new paragraph, plus `**bold**`, `*italic*` and `[link text](https://…)`.

## Interactive features on the site

- Full-screen image viewer: arrow keys, swipe on phones, click to zoom into detail
- Visitors can switch each gallery between **grid, masonry, large and slideshow** views
- Filter buttons by series and year
- "Available" works show a badge and an **Enquire about this piece** button that pre-fills the contact form
- Blog topic filters, search, and next/previous post links
- Fade-in on scroll, a shrinking sticky header, back-to-top button, mobile menu

## Contact form

GitHub Pages can't send email by itself. Make a free form at [formspree.io](https://formspree.io), paste its address into **Settings & style → Contact form**, and messages arrive by email. Without one, the form opens the visitor's email app, using the email address set in Settings.

## Using your own domain (jessiehigginson.co.uk)

In **Settings → Pages → Custom domain**, enter `www.jessiehigginson.co.uk` and follow GitHub's DNS instructions at your domain registrar. Tick **Enforce HTTPS** once it appears. Old Squarespace addresses such as `/constructions` or `/blog/2021/2/22/window-installation` are redirected to the matching new page.

## Previewing on your own computer

Browsers block `data/content.json` when you open `index.html` as a file. Instead, run `python3 -m http.server` in this folder and open http://localhost:8000.
