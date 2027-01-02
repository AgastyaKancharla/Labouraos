import re,sys
s=open('/home/claude/laboura/tap.py').read()
s=s.replace("for i,(sel,w) in enumerate([('a',4000)]+[(x,6000) for x in sys.argv[1:]]):","for i,(sel,w) in enumerate([(x,5000) for x in sys.argv[1:]]):")
s=s.replace("if i%2==0: g","if True: g").replace("l.click()","pass")
exec(compile(s,'t','exec'))
