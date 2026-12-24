"""Private per-installation application history and stable Telegram button IDs."""
import hashlib
import sqlite3
from contextlib import closing
from datetime import datetime
from urllib.parse import urlsplit


def identity(url):
    p=urlsplit(url)
    if p.hostname and (p.hostname=='hh.ru' or p.hostname.endswith('.hh.ru')):
        url='hh.ru'+p.path.rstrip('/')
    return hashlib.sha256(url.encode()).hexdigest()[:24]


def db():
    con=sqlite3.connect('applications.sqlite3',timeout=10)
    con.execute('CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, applied TEXT)')
    return con


def history():
    with closing(db()) as con:
        return con.execute("SELECT title,url,applied FROM jobs WHERE applied IS NOT NULL ORDER BY applied DESC,rowid DESC").fetchall()


def change(key,apply):
    with closing(db()) as con,con:
        if apply:
            con.execute('UPDATE jobs SET applied=coalesce(applied,?) WHERE id=?',(datetime.now().astimezone().isoformat(timespec='seconds'),key))
        else:
            con.execute('UPDATE jobs SET applied=NULL WHERE id=?',(key,))
        return con.execute('SELECT title,url,applied FROM jobs WHERE id=?',(key,)).fetchone()


def controls(jobs):
    rows=[]
    with closing(db()) as con,con:
        for i,(title,url) in enumerate(jobs,1):
            key=identity(url)
            con.execute('INSERT OR IGNORE INTO jobs(id,title,url) VALUES(?,?,?)',(key,title,url))
            applied=con.execute('SELECT applied FROM jobs WHERE id=?',(key,)).fetchone()[0]
            rows.append([dict(text=f'{i} · Откликнуться ↗',url=url),
                         dict(text='✓ Снять отметку' if applied else 'Я откликнулся',
                              callback_data=('undo:' if applied else 'apply:')+key)])
    return rows
