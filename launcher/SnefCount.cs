using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Tema
{
    public static readonly Color Fundo = Color.FromArgb(244, 248, 247);
    public static readonly Color Escuro = Color.FromArgb(1, 83, 81);
    public static readonly Color Verde = Color.FromArgb(47, 158, 115);
    public static readonly Color Claro = Color.FromArgb(232, 245, 239);
    public static readonly Color Texto = Color.FromArgb(32, 45, 43);
    public static readonly Color Suave = Color.FromArgb(120, 137, 133);
    public static readonly Color Amarelo = Color.FromArgb(240, 170, 40);
    public static readonly Color Vermelho = Color.FromArgb(217, 83, 79);
    public static readonly Color Apagado = Color.FromArgb(178, 190, 187);

    public static GraphicsPath Arredondado(RectangleF r, float raio)
    {
        var d = raio * 2;
        var caminho = new GraphicsPath();
        caminho.AddArc(r.X, r.Y, d, d, 180, 90);
        caminho.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        caminho.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        caminho.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        caminho.CloseFigure();
        return caminho;
    }

    public static void Preencher(Graphics g, RectangleF r, float raio, Color cor)
    {
        using (var caminho = Arredondado(r, raio))
        using (var pincel = new SolidBrush(cor))
            g.FillPath(pincel, caminho);
    }

    public static void Escrever(Graphics g, string texto, Font fonte, Color cor, RectangleF onde, StringAlignment lado)
    {
        using (var pincel = new SolidBrush(cor))
        using (var formato = new StringFormat { Alignment = lado, LineAlignment = StringAlignment.Center })
            g.DrawString(texto, fonte, pincel, onde, formato);
    }
}

enum Estilo { Principal, Cartao, Link, Janela }

class Botao : Button
{
    public Estilo Estilo;
    public Color Cor = Tema.Verde;
    public string Simbolo = "";
    public float Escala = 1;
    bool emCima;
    bool apertado;

    public Botao()
    {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.SupportsTransparentBackColor, true);
        BackColor = Color.Transparent;
        FlatStyle = FlatStyle.Flat;
        FlatAppearance.BorderSize = 0;
        Cursor = Cursors.Hand;
        TabStop = false;
    }

    protected override void OnMouseEnter(EventArgs e) { emCima = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { emCima = apertado = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseDown(MouseEventArgs e) { apertado = true; Invalidate(); base.OnMouseDown(e); }
    protected override void OnMouseUp(MouseEventArgs e) { apertado = false; Invalidate(); base.OnMouseUp(e); }
    protected override void OnEnabledChanged(EventArgs e) { emCima = apertado = false; Invalidate(); base.OnEnabledChanged(e); }

    protected override void OnPaint(PaintEventArgs e)
    {
        InvokePaintBackground(this, e);
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

        var area = new RectangleF(1, 1, Width - 3, Height - 3);
        if (apertado) area.Inflate(-2 * Escala, -2 * Escala);
        var centro = StringAlignment.Center;

        if (Estilo == Estilo.Principal)
        {
            var cor = !Enabled ? Tema.Apagado : emCima ? Tema.Escuro : Cor;
            Tema.Preencher(g, area, area.Height / 2, cor);
            Tema.Escrever(g, Text, Font, Color.White, area, centro);
        }
        else if (Estilo == Estilo.Cartao)
        {
            var cor = Enabled ? Cor : Tema.Apagado;
            Tema.Preencher(g, area, 18 * Escala, Enabled && emCima ? Color.FromArgb(30, Cor) : Color.White);
            using (var caminho = Tema.Arredondado(area, 18 * Escala))
            using (var caneta = new Pen(Enabled && emCima ? Cor : Color.FromArgb(224, 234, 231), 1.5f * Escala))
                g.DrawPath(caneta, caminho);
            using (var icone = new Font("Segoe MDL2 Assets", 17))
                Tema.Escrever(g, Simbolo, icone, cor, new RectangleF(area.X, area.Y + 6 * Escala, area.Width, area.Height * 0.55f), centro);
            Tema.Escrever(g, Text, Font, Enabled ? Tema.Texto : Tema.Apagado, new RectangleF(area.X, area.Y + area.Height * 0.58f, area.Width, area.Height * 0.34f), centro);
        }
        else if (Estilo == Estilo.Link)
        {
            Tema.Escrever(g, Text, Font, emCima ? Tema.Escuro : Tema.Verde, area, centro);
        }
        else
        {
            if (emCima) Tema.Preencher(g, area, area.Height / 2, Color.FromArgb(55, Color.White));
            using (var icone = new Font("Segoe MDL2 Assets", 8))
                Tema.Escrever(g, Simbolo, icone, Color.White, area, centro);
        }
    }
}

class Janela : Form
{
    const int Porta = 3001;
    const int Largura = 440;
    const int AlturaFechada = 578;
    const int AlturaAberta = 778;
    const string ChaveDoWindows = @"Software\Microsoft\Windows\CurrentVersion\Run";

    enum Estado { Desligado, Ligando, Ligado, PorFora, Problema }

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr janela, int mensagem, int a, int b);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr janela);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr janela, int atributo, ref int valor, int tamanho);

    static bool abrirNavegador = true;
    static bool ligouComOWindows;
    int quedas;
    DateTime ultimaQueda;
    DateTime? religarEm;
    CheckBox comWindows;

    readonly float escala;
    readonly string pastaDoApp = AppDomain.CurrentDomain.BaseDirectory;
    readonly Font fonteTitulo = new Font("Segoe UI", 21, FontStyle.Bold);
    readonly Font fonteEstado = new Font("Segoe UI", 15, FontStyle.Bold);
    readonly Font fonteTexto = new Font("Segoe UI", 9.5f);
    readonly Font fonteBotao = new Font("Segoe UI Semibold", 10);
    readonly System.Windows.Forms.Timer relogio = new System.Windows.Forms.Timer { Interval = 700 };
    readonly System.Windows.Forms.Timer pulso = new System.Windows.Forms.Timer { Interval = 60 };
    readonly TextBox caixa = new TextBox();
    Image logo;
    Botao abrir, iniciar, reiniciar, parar, detalhes;

    Process servidor;
    StreamWriter registro;
    Estado estado = Estado.Desligado;
    DateTime desde;
    bool abrirQuandoLigar;
    float fase;

    [STAThread]
    static void Main(string[] args)
    {
        ligouComOWindows = Array.IndexOf(args, "/iniciodowindows") >= 0;
        abrirNavegador = !ligouComOWindows && Array.IndexOf(args, "/semnavegador") < 0;
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        bool primeiro, novo;
        using (var trava = new Mutex(true, "SnefCount", out primeiro))
        using (var chamar = new EventWaitHandle(false, EventResetMode.AutoReset, "SnefCountMostrar", out novo))
        {
            if (!primeiro)
            {
                chamar.Set();
                return;
            }

            var janela = new Janela();
            var espera = ThreadPool.RegisterWaitForSingleObject(chamar, delegate
            {
                if (janela.IsHandleCreated) janela.BeginInvoke((Action)janela.Aparecer);
            }, null, -1, false);
            Application.Run(janela);
            espera.Unregister(null);
        }
    }

    Janela()
    {
        using (var g = CreateGraphics()) escala = g.DpiX / 96f;

        Text = "SnefCount";
        FormBorderStyle = FormBorderStyle.None;
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(S(Largura), S(AlturaFechada));
        DoubleBuffered = true;
        BackColor = Tema.Fundo;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);

        var foto = Path.Combine(pastaDoApp, "..", "FrontEnd", "frontend", "src", "assets", "snef_fr.jpg");
        if (File.Exists(foto)) logo = Image.FromFile(foto);

        var minimizar = Criar("Minimizar", Estilo.Janela, 364, 14, 28, 28);
        minimizar.Simbolo = "";
        minimizar.Click += delegate { WindowState = FormWindowState.Minimized; };
        var fechar = Criar("Fechar", Estilo.Janela, 398, 14, 28, 28);
        fechar.Simbolo = "";
        fechar.Click += delegate { Close(); };

        abrir = Criar("Abrir SnefCount", Estilo.Principal, 24, 310, 392, 54);
        abrir.Font = new Font("Segoe UI", 12.5f, FontStyle.Bold);
        abrir.Click += delegate { Navegar(); };

        iniciar = Criar("Iniciar servidor", Estilo.Cartao, 24, 382, 124, 86);
        iniciar.Simbolo = "";
        iniciar.Click += delegate { Ligar(true); };

        reiniciar = Criar("Reiniciar", Estilo.Cartao, 158, 382, 124, 86);
        reiniciar.Simbolo = "";
        reiniciar.Cor = Tema.Amarelo;
        reiniciar.Click += delegate { Desligar(); Ligar(false); };

        parar = Criar("Parar servidor", Estilo.Cartao, 292, 382, 124, 86);
        parar.Simbolo = "";
        parar.Cor = Tema.Vermelho;
        parar.Click += delegate { if (Confirmar()) Desligar(); };

        detalhes = Criar("ver detalhes", Estilo.Link, 150, 480, 140, 24);
        detalhes.Click += delegate
        {
            var abrindo = !caixa.Visible;
            caixa.Visible = abrindo;
            ClientSize = new Size(S(Largura), S(abrindo ? AlturaAberta : AlturaFechada));
            detalhes.Text = abrindo ? "esconder detalhes" : "ver detalhes";
            Invalidate();
        };

        caixa.SetBounds(S(36), S(578), S(368), S(180));
        caixa.Multiline = true;
        caixa.ReadOnly = true;
        caixa.ScrollBars = ScrollBars.Vertical;
        caixa.BorderStyle = BorderStyle.None;
        caixa.BackColor = Color.White;
        caixa.ForeColor = Tema.Suave;
        caixa.Font = new Font("Consolas", 8);
        caixa.Visible = false;
        caixa.TabStop = false;
        Controls.Add(caixa);

        comWindows = new CheckBox
        {
            Text = "ligar sozinho quando o computador ligar",
            Font = fonteTexto,
            ForeColor = Tema.Texto,
            BackColor = Tema.Fundo,
            AutoSize = false,
            TextAlign = ContentAlignment.MiddleLeft,
            Cursor = Cursors.Hand,
            TabStop = false,
            Checked = LigaComOWindows()
        };
        comWindows.SetBounds(S(84), S(508), S(300), S(24));
        comWindows.CheckedChanged += delegate { MarcarInicio(comWindows.Checked); };
        Controls.Add(comWindows);

        relogio.Tick += Conferir;
        pulso.Tick += delegate
        {
            fase += 0.12f;
            Invalidate(new Rectangle(S(36), S(206), S(64), S(72)));
        };
        Atualizar();
    }

    static bool LigaComOWindows()
    {
        using (var chave = Registry.CurrentUser.OpenSubKey(ChaveDoWindows))
            return chave != null && chave.GetValue("SnefCount") != null;
    }

    static void MarcarInicio(bool sim)
    {
        using (var chave = Registry.CurrentUser.CreateSubKey(ChaveDoWindows))
        {
            if (sim) chave.SetValue("SnefCount", "\"" + Application.ExecutablePath + "\" /iniciodowindows");
            else chave.DeleteValue("SnefCount", false);
        }
    }

    int S(float valor)
    {
        return (int)Math.Round(valor * escala);
    }

    Botao Criar(string texto, Estilo estilo, int x, int y, int largura, int altura)
    {
        var botao = new Botao { Text = texto, Estilo = estilo, Escala = escala, Font = fonteBotao };
        botao.SetBounds(S(x), S(y), S(largura), S(altura));
        Controls.Add(botao);
        return botao;
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var p = base.CreateParams;
            p.Style |= 0x20000;
            p.ClassStyle |= 0x20000;
            return p;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        var redondo = 2;
        DwmSetWindowAttribute(Handle, 33, ref redondo, sizeof(int));
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        relogio.Start();
        pulso.Start();
        Ligar(true);
        if (ligouComOWindows) WindowState = FormWindowState.Minimized;
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        ReleaseCapture();
        SendMessage(Handle, 0xA1, 2, 0);
    }

    protected override void OnPaintBackground(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.Clear(Tema.Fundo);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;

        var topo = new Rectangle(0, 0, S(Largura), S(244));
        using (var degrade = new LinearGradientBrush(topo, Tema.Escuro, Tema.Verde, 60f))
            g.FillRectangle(degrade, topo);
        using (var bolha = new SolidBrush(Color.FromArgb(22, Color.White)))
        {
            g.FillEllipse(bolha, S(-50), S(120), S(170), S(170));
            g.FillEllipse(bolha, S(320), S(40), S(190), S(190));
            g.FillEllipse(bolha, S(70), S(-30), S(80), S(80));
        }

        var moldura = new RectangleF(S(174), S(28), S(92), S(92));
        Tema.Preencher(g, moldura, S(26), Color.White);
        var dentro = moldura;
        dentro.Inflate(-S(5), -S(5));
        using (var recorte = Tema.Arredondado(dentro, S(22)))
        {
            var antes = g.Save();
            g.SetClip(recorte);
            if (logo != null)
                g.DrawImage(logo, dentro, new RectangleF(logo.Width * 0.165f, 0, logo.Width * 0.67f, logo.Height * 0.65f), GraphicsUnit.Pixel);
            else
                Tema.Preencher(g, dentro, S(22), Tema.Escuro);
            g.Restore(antes);
        }

        Tema.Escrever(g, "SnefCount", fonteTitulo, Color.White, new RectangleF(0, S(126), S(Largura), S(40)), StringAlignment.Center);
        Tema.Escrever(g, "contagem de pessoas em tempo real", fonteTexto, Color.FromArgb(215, Color.White), new RectangleF(0, S(166), S(Largura), S(20)), StringAlignment.Center);

        var cartao = new RectangleF(S(24), S(198), S(392), S(92));
        var sombra = cartao;
        sombra.Offset(0, S(5));
        Tema.Preencher(g, sombra, S(22), Color.FromArgb(28, 1, 60, 50));
        Tema.Preencher(g, cartao, S(22), Color.White);

        string titulo, frase;
        Color cor;
        Descrever(out titulo, out frase, out cor);

        var centro = new PointF(S(68), S(244));
        var vivo = estado == Estado.Ligado || estado == Estado.Ligando || estado == Estado.PorFora;
        var halo = S(18) + (vivo ? (float)(Math.Sin(fase) + 1) * S(4) : 0);
        using (var pincel = new SolidBrush(Color.FromArgb(45, cor)))
            g.FillEllipse(pincel, centro.X - halo, centro.Y - halo, halo * 2, halo * 2);
        using (var pincel = new SolidBrush(cor))
            g.FillEllipse(pincel, centro.X - S(10), centro.Y - S(10), S(20), S(20));

        Tema.Escrever(g, titulo, fonteEstado, Tema.Texto, new RectangleF(S(104), S(212), S(300), S(36)), StringAlignment.Near);
        Tema.Escrever(g, frase, fonteTexto, Tema.Suave, new RectangleF(S(105), S(246), S(300), S(34)), StringAlignment.Near);

        Tema.Escrever(g, "pode minimizar de boa · fechar desliga tudo", fonteTexto, Tema.Suave, new RectangleF(0, S(540), S(Largura), S(22)), StringAlignment.Center);

        if (caixa.Visible) Tema.Preencher(g, new RectangleF(S(24), S(570), S(392), S(196)), S(18), Color.White);
    }

    void Descrever(out string titulo, out string frase, out Color cor)
    {
        switch (estado)
        {
            case Estado.Ligando:
                titulo = "Ligando...";
                frase = "só um instante, já já abre";
                cor = Tema.Amarelo;
                break;
            case Estado.Ligado:
                var tempo = DateTime.Now - desde;
                titulo = "Tudo ligado!";
                frase = tempo.TotalMinutes < 1 ? "câmeras contando e gravando"
                    : "contando e gravando há " + (tempo.TotalHours >= 1 ? (int)tempo.TotalHours + "h " : "") + tempo.Minutes + "min";
                cor = Tema.Verde;
                break;
            case Estado.PorFora:
                titulo = "Já está ligado";
                frase = "o servidor foi iniciado por outra janela";
                cor = Tema.Verde;
                break;
            case Estado.Problema:
                titulo = "Ops, algo deu errado";
                frase = religarEm != null ? "vou tentar ligar de novo sozinho" : "clique em ver detalhes ou tente iniciar de novo";
                cor = Tema.Vermelho;
                break;
            default:
                titulo = "Desligado";
                frase = "as câmeras não estão contando agora";
                cor = Tema.Apagado;
                break;
        }
    }

    void Atualizar()
    {
        var rodando = servidor != null;
        abrir.Enabled = estado == Estado.Ligado || estado == Estado.PorFora;
        iniciar.Enabled = !rodando && estado != Estado.PorFora;
        reiniciar.Enabled = rodando;
        parar.Enabled = rodando;
        Invalidate();
    }

    static bool NoAr()
    {
        try
        {
            using (var cliente = new TcpClient())
                return cliente.ConnectAsync("127.0.0.1", Porta).Wait(300) && cliente.Connected;
        }
        catch
        {
            return false;
        }
    }

    static void Navegar()
    {
        if (abrirNavegador) Process.Start("http://localhost:" + Porta + "/");
    }

    void Aparecer()
    {
        WindowState = FormWindowState.Normal;
        Activate();
        SetForegroundWindow(Handle);
        if (estado == Estado.Ligado || estado == Estado.PorFora) Navegar();
    }

    void Anotar(string linha)
    {
        if (linha == null || IsDisposed || !IsHandleCreated) return;
        BeginInvoke((Action)delegate
        {
            var texto = DateTime.Now.ToString("HH:mm:ss") + "  " + linha;
            if (registro != null) registro.WriteLine(texto);
            if (caixa.TextLength > 40000) caixa.Text = caixa.Text.Substring(caixa.TextLength - 20000);
            caixa.AppendText(texto + Environment.NewLine);
        });
    }

    void Ligar(bool abrirDepois)
    {
        if (servidor != null) return;

        if (NoAr())
        {
            estado = Estado.PorFora;
            Atualizar();
            if (abrirDepois) Navegar();
            return;
        }

        var pasta = Path.GetFullPath(Path.Combine(pastaDoApp, "..", "BackEnd"));
        var dados = new ProcessStartInfo("node", "src/server.js")
        {
            WorkingDirectory = pasta,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        dados.EnvironmentVariables["PORT"] = Porta.ToString();

        try
        {
            if (registro == null) registro = new StreamWriter(Path.Combine(pasta, "snefcount.log"), false) { AutoFlush = true };
            servidor = new Process { StartInfo = dados };
            servidor.OutputDataReceived += delegate(object o, DataReceivedEventArgs linha) { Anotar(linha.Data); };
            servidor.ErrorDataReceived += delegate(object o, DataReceivedEventArgs linha) { Anotar(linha.Data); };
            servidor.Start();
            servidor.BeginOutputReadLine();
            servidor.BeginErrorReadLine();
        }
        catch (Exception erro)
        {
            servidor = null;
            estado = Estado.Problema;
            Anotar("Não consegui iniciar. Confira se o Node.js está instalado. " + erro.Message);
            Atualizar();
            return;
        }

        abrirQuandoLigar = abrirDepois;
        desde = DateTime.Now;
        estado = Estado.Ligando;
        Atualizar();
    }

    void Desligar()
    {
        religarEm = null;
        if (servidor == null) return;

        var processo = servidor;
        servidor = null;
        if (!processo.HasExited)
        {
            var matar = new ProcessStartInfo("taskkill", "/PID " + processo.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true };
            Process.Start(matar).WaitForExit(5000);
            processo.WaitForExit(3000);
        }
        Anotar("Servidor parado.");
        estado = Estado.Desligado;
        Atualizar();
    }

    void Conferir(object origem, EventArgs e)
    {
        if (servidor != null && servidor.HasExited)
        {
            servidor = null;
            estado = Estado.Problema;
            AgendarReligada();
            Atualizar();
            return;
        }

        if (religarEm != null && DateTime.Now >= religarEm)
        {
            religarEm = null;
            Ligar(false);
            return;
        }

        if (estado == Estado.Ligando && NoAr())
        {
            estado = Estado.Ligado;
            desde = DateTime.Now;
            Atualizar();
            if (abrirQuandoLigar) Navegar();
        }
        else if (estado == Estado.Ligando && (DateTime.Now - desde).TotalSeconds > 90)
        {
            Desligar();
            estado = Estado.Problema;
            AgendarReligada();
            Atualizar();
        }
        else if (estado == Estado.Ligado)
        {
            Invalidate(new Rectangle(S(104), S(246), S(300), S(34)));
        }
    }

    void AgendarReligada()
    {
        if (DateTime.Now - ultimaQueda > TimeSpan.FromMinutes(10)) quedas = 0;
        ultimaQueda = DateTime.Now;
        quedas++;
        religarEm = DateTime.Now.AddSeconds(quedas <= 3 ? 5 : 60);
    }

    bool Confirmar()
    {
        return MessageBox.Show(this, "Quer mesmo desligar?\n\nAs câmeras param de contar e de gravar.", "SnefCount", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes;
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (servidor != null && e.CloseReason == CloseReason.UserClosing && !Confirmar())
        {
            e.Cancel = true;
            return;
        }
        relogio.Stop();
        pulso.Stop();
        Desligar();
        base.OnFormClosing(e);
    }
}
