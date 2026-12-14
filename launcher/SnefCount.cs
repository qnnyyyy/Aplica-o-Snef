using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;

class SnefCount : ApplicationContext
{
    const int Porta = 3001;
    static bool abrirNavegador = true;

    readonly NotifyIcon icone = new NotifyIcon();
    readonly System.Windows.Forms.Timer relogio = new System.Windows.Forms.Timer();
    readonly DateTime inicio = DateTime.Now;
    Process servidor;
    StreamWriter registro;
    bool aberto;

    [STAThread]
    static void Main(string[] args)
    {
        abrirNavegador = Array.IndexOf(args, "/semnavegador") < 0;
        Application.EnableVisualStyles();

        bool primeiro;
        using (var trava = new Mutex(true, "SnefCount", out primeiro))
        {
            if (NoAr())
            {
                Abrir();
                return;
            }
            if (!primeiro)
            {
                Avisar("O SnefCount já está abrindo. Aguarde alguns segundos.", MessageBoxIcon.Information);
                return;
            }

            var app = new SnefCount();
            if (app.Ligar()) Application.Run(app);
        }
    }

    static bool NoAr()
    {
        try
        {
            using (var cliente = new TcpClient())
                return cliente.ConnectAsync("127.0.0.1", Porta).Wait(400) && cliente.Connected;
        }
        catch
        {
            return false;
        }
    }

    static void Abrir()
    {
        if (abrirNavegador) Process.Start("http://localhost:" + Porta + "/");
    }

    static void Avisar(string texto, MessageBoxIcon tipo)
    {
        MessageBox.Show(texto, "SnefCount", MessageBoxButtons.OK, tipo);
    }

    bool Ligar()
    {
        var pasta = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", "BackEnd"));
        if (!File.Exists(Path.Combine(pasta, "src", "server.js")))
        {
            Avisar("Não achei a pasta da aplicação:\n" + pasta, MessageBoxIcon.Error);
            return false;
        }

        var dados = new ProcessStartInfo("node", "src/server.js")
        {
            WorkingDirectory = pasta,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        dados.EnvironmentVariables["PORT"] = Porta.ToString();

        try
        {
            registro = new StreamWriter(Path.Combine(pasta, "snefcount.log"), false) { AutoFlush = true };
            servidor = new Process { StartInfo = dados };
            servidor.OutputDataReceived += Anotar;
            servidor.ErrorDataReceived += Anotar;
            servidor.Start();
            servidor.BeginOutputReadLine();
            servidor.BeginErrorReadLine();
        }
        catch (Exception erro)
        {
            Avisar("Não consegui iniciar. Confira se o Node.js está instalado.\n\n" + erro.Message, MessageBoxIcon.Error);
            return false;
        }

        var menu = new ContextMenuStrip();
        menu.Items.Add("Abrir o SnefCount", null, delegate { Abrir(); });
        menu.Items.Add("Fechar o SnefCount", null, delegate { Fechar(); });

        icone.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        icone.Text = "SnefCount";
        icone.ContextMenuStrip = menu;
        icone.DoubleClick += delegate { Abrir(); };
        icone.Visible = true;
        icone.ShowBalloonTip(4000, "SnefCount", "Abrindo, aguarde um pouco...", ToolTipIcon.Info);

        relogio.Interval = 700;
        relogio.Tick += Conferir;
        relogio.Start();
        return true;
    }

    void Anotar(object origem, DataReceivedEventArgs linha)
    {
        if (linha.Data == null) return;
        lock (registro) registro.WriteLine(linha.Data);
    }

    void Conferir(object origem, EventArgs e)
    {
        if (servidor.HasExited)
        {
            Desistir("A aplicação parou. Abra o SnefCount de novo.");
            return;
        }
        if (aberto) return;

        if (NoAr())
        {
            aberto = true;
            Abrir();
            icone.ShowBalloonTip(5000, "SnefCount", "Pronto. Para fechar, clique com o botão direito neste ícone.", ToolTipIcon.Info);
        }
        else if ((DateTime.Now - inicio).TotalSeconds > 90)
        {
            Desistir("A aplicação não respondeu. Confira a internet e tente de novo.");
        }
    }

    void Desistir(string texto)
    {
        relogio.Stop();
        Avisar(texto + "\n\nDetalhes em BackEnd\\snefcount.log", MessageBoxIcon.Warning);
        Encerrar();
    }

    void Fechar()
    {
        var resposta = MessageBox.Show("Fechar o SnefCount?\n\nAs câmeras param de contar e de gravar.", "SnefCount", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
        if (resposta == DialogResult.Yes) Encerrar();
    }

    void Encerrar()
    {
        relogio.Stop();
        if (!servidor.HasExited)
        {
            var matar = new ProcessStartInfo("taskkill", "/PID " + servidor.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true };
            Process.Start(matar).WaitForExit(5000);
        }
        icone.Visible = false;
        ExitThread();
    }
}
