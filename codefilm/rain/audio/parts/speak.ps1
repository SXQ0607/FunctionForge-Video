$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$items = ConvertFrom-Json @'
[{"index": 0, "text": "雨，是一帧一帧算出来的", "at": 1.2, "until": 4.6, "out": "D:\\projects\\FunctionForge-Video\\codefilm\\rain\\audio\\parts\\line_0.raw.wav", "rate": 3, "duration": 3.133}]
'@
foreach ($item in $items) {
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $synth.SelectVoice('Microsoft Huihui Desktop')
  $synth.Rate = [int]$item.rate
  $synth.Volume = 100
  $synth.SetOutputToWaveFile($item.out)
  $synth.Speak($item.text)
  $synth.SetOutputToNull()
  $synth.Dispose()
}
