#!/usr/bin/env python3
"""Makes the SQL files for a new station's own StoreOps database.

    python3 setup/new-station/make_setup.py --ref <project id> --store "Station name" --number 1234 \
        --owner-email owner@example.com --owner-name "Owner Name" [--admin-email martin@...] [--admin-name "Martin"] --out <folder>

Writes into --out (keep it outside the repo: it holds the new station's emails):
  01_schema.sql        the whole database structure, pointed at the new project
  02_starter_data.sql  the store, its chat, Ontario stat holidays, payroll settings, fresh private tokens, the two timed jobs
  03_owners.sql        makes the owner's login (and Martin's, as a second owner) owners of this copy
and prints the line to add to STOREOPS_SITES in build/app/index.html.
Nothing here touches any database: the files are run by hand, in order, on the NEW project only.
"""
import argparse, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def lit(s):
    return "'" + str(s).replace("'", "''") + "'"


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--ref', required=True, help='the new Supabase project id (the part before .supabase.co)')
    a.add_argument('--store', required=True, help='station name, e.g. "Walkerton"')
    a.add_argument('--number', default='', help='store / business unit number printed on its till reports (optional)')
    a.add_argument('--tz', default='America/Toronto')
    a.add_argument('--owner-email', default='')
    a.add_argument('--owner-name', default='Owner')
    a.add_argument('--admin-email', default='', help="Martin's login on the new copy (optional)")
    a.add_argument('--admin-name', default='Martin')
    a.add_argument('--site', default='', help='the new website address, e.g. walkerton-storeops.netlify.app')
    a.add_argument('--out', required=True)
    o = a.parse_args()
    if not re.fullmatch(r'[a-z0-9]{10,40}', o.ref):
        sys.exit('--ref must be the project id: lower-case letters and digits')
    os.makedirs(o.out, exist_ok=True)

    schema = open(os.path.join(HERE, '01_schema.sql')).read().replace('__PROJECT_REF__', o.ref)
    open(os.path.join(o.out, '01_schema.sql'), 'w').write(schema)

    starter = open(os.path.join(HERE, '02_starter_data.sql')).read()
    starter = (starter.replace('__PROJECT_REF__', o.ref).replace("'__STORE_NAME__'", lit(o.store))
               .replace("'__STORE_NUMBER__'", lit(o.number) if o.number else 'null').replace("'__TIMEZONE__'", lit(o.tz)))
    open(os.path.join(o.out, '02_starter_data.sql'), 'w').write(starter)

    owners = ["-- Run after both people have a login (Supabase > Authentication > Add user, with 'Auto Confirm User' ticked).",
              "-- Both are owners of this copy: they see everything in it. Martin's own stores are in a different database and are not visible here."]
    for email, name in ((o.owner_email, o.owner_name), (o.admin_email, o.admin_name)):
        if not email:
            continue
        owners.append(
            "insert into public.profiles(id,full_name,role,store_id,email,active)\n"
            f" select id,{lit(name)},'owner',null,email,true from auth.users where lower(email)=lower({lit(email)})\n"
            " on conflict (id) do update set role='owner', store_id=null, active=true, full_name=excluded.full_name;")
    owners.append("select full_name, email, role from public.profiles where role='owner';  -- should list each owner above")
    open(os.path.join(o.out, '03_owners.sql'), 'w').write('\n'.join(owners) + '\n')

    site = o.site or 'NEW-SITE.netlify.app'
    print('Files written to', o.out)
    print('Add to STOREOPS_SITES in build/app/index.html (key = the new project\'s publishable key, vapid = new public VAPID key):')
    print(f"  '{site}': {{url:'https://{o.ref}.supabase.co', key:'sb_publishable_…', vapid:'…', subtitle:{lit('Staff management for ' + o.store)}}},")


if __name__ == '__main__':
    main()
