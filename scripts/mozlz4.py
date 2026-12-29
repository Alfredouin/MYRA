import struct
MAGIC=b'mozLz40\0'
def lz4_block_decode(src, size):
    dst=bytearray(); i=0; n=len(src)
    while i<n:
        tok=src[i]; i+=1
        lit=tok>>4
        if lit==15:
            while True:
                b=src[i]; i+=1; lit+=b
                if b!=255: break
        dst+=src[i:i+lit]; i+=lit
        if i>=n: break
        off=src[i]|(src[i+1]<<8); i+=2
        ml=tok&15
        if ml==15:
            while True:
                b=src[i]; i+=1; ml+=b
                if b!=255: break
        ml+=4; start=len(dst)-off
        for k in range(ml): dst.append(dst[start+k])
    assert len(dst)==size,(len(dst),size)
    return bytes(dst)
def lz4_block_encode_literals(data):
    # a valid LZ4 block made of one literal run (no matches)
    out=bytearray(); n=len(data)
    if n>=15:
        out.append(15<<4); r=n-15
        while r>=255: out.append(255); r-=255
        out.append(r)
    else: out.append(n<<4)
    out+=data; return bytes(out)
def read(path):
    b=open(path,'rb').read(); assert b[:8]==MAGIC, path
    size=struct.unpack('<I',b[8:12])[0]; return lz4_block_decode(b[12:],size)
def write(path,data):
    open(path,'wb').write(MAGIC+struct.pack('<I',len(data))+lz4_block_encode_literals(data))
